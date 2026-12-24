"""有界的 DINO ROS String 分块协议；无自定义消息或绝对跨机时钟。"""
import base64
import hashlib
import json
import math
import time
import uuid

CHUNK = 768
MAX_BYTES = 4 * 1024 * 1024
MAX_PARTS = math.ceil(MAX_BYTES / CHUNK)
TOPIC = '/stage4/dino'


def packets(identity, value):
    raw = json.dumps(value, ensure_ascii=True, allow_nan=False, separators=(',', ':')).encode()
    if len(raw) > MAX_BYTES:
        raise ValueError('DINO ROS request/response exceeds 4 MiB')
    digest = hashlib.sha256(raw).hexdigest()
    total = math.ceil(len(raw) / CHUNK)
    for index in range(total):
        yield json.dumps(dict(id=identity, part=index, total=total, sha256=digest,
                              data=base64.b64encode(raw[index*CHUNK:(index+1)*CHUNK]).decode()),
                         separators=(',', ':'))


class Assembly:
    def __init__(self, timeout=10., limit=4):
        self.timeout, self.limit = timeout, limit
        self.pending = {}
        self.done = {}

    def receive(self, message):
        now = time.monotonic()
        self.pending = {k:v for k,v in self.pending.items() if now-v['at'] < self.timeout}
        self.done = {k:v for k,v in self.done.items() if now-v < self.timeout}
        data = json.loads(message)
        identity = data['id']
        if not isinstance(identity, str) or len(identity) != 32:
            raise ValueError('invalid request ID')
        uuid.UUID(hex=identity)
        index, total = data['part'], data['total']
        if type(index) is not int or type(total) is not int or not 0 <= index < total <= MAX_PARTS:
            raise ValueError('invalid chunk index/count')
        digest = data['sha256']
        if not isinstance(digest, str) or len(digest) != 64:
            raise ValueError('invalid payload digest')
        if identity in self.done:
            return None
        encoded = data['data']
        if not isinstance(encoded, str) or len(encoded) > 1024:
            raise ValueError('oversize chunk')
        part = base64.b64decode(encoded, validate=True)
        if not part or len(part) > CHUNK or (index < total-1 and len(part) != CHUNK):
            raise ValueError('invalid chunk size')
        if identity not in self.pending:
            if len(self.pending) >= self.limit:
                raise ValueError('too many incomplete requests')
            self.pending[identity] = dict(at=now, total=total, digest=digest, parts={})
        entry = self.pending[identity]
        if entry['total'] != total or entry['digest'] != digest:
            raise ValueError('conflicting request chunks')
        previous = entry['parts'].get(index)
        if previous is not None and previous != part:
            raise ValueError('conflicting duplicate chunk')
        entry['parts'][index] = part
        if len(entry['parts']) != total:
            return None
        self.pending.pop(identity)
        raw = b''.join(entry['parts'][i] for i in range(total))
        if len(raw) > MAX_BYTES or hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError('payload digest mismatch')
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError('expected object')
        self.done[identity] = now
        if len(self.done) > 128:
            self.done.pop(next(iter(self.done)))
        return identity, result, entry['at']


def qos():
    from rclpy.qos import QoSProfile, ReliabilityPolicy
    return QoSProfile(depth=8192, reliability=ReliabilityPolicy.RELIABLE)
