# Copyright (c) 2026 HOUMO AI
# SPDX-License-Identifier: Apache-2.0
"""共享常驻 DINO worker 和推理路径；不依赖 HTTP/ROS。"""
import base64
import json
from pathlib import Path
import socket
import subprocess
import sys
import time


def interface(count, name_at, info_for):
    tensors = []
    for i in range(count):
        name = name_at(i)
        info = info_for(name)
        tensors.append((name, info.dtype, tuple(info.shape)))
    if len({name for name, _, _ in tensors}) != count:
        raise ValueError('Duplicate tensor names')
    return tensors


class Detector:
    def __init__(self, model, tokenizer, device):
        sys.path.insert(0, str(Path(__file__).resolve().parent/'tcim_python'))
        import tcim_lite as tcim
        from pipeline import Pipeline

        self.manager = tcim.runtime.DevManager([device], 'Xh2HalBackend')
        self.model = m = tcim.runtime.load(str(model), option=tcim.runtime.Option(self.manager))
        inputs = interface(m.get_num_inputs(), m.get_input_name, m.get_input_info)
        outputs = interface(m.get_num_outputs(), m.get_output_name, m.get_output_info)
        self.pipeline = Pipeline(inputs, outputs, tokenizer)

    def run(self, values, timings):
        start = time.perf_counter()
        for name, array in values.items():
            self.model.set_input(name, array)
        timings['native_set_input_ms'] = (time.perf_counter()-start)*1000
        start = time.perf_counter()
        self.model.run(sync=True)
        timings['native_run_sync_ms'] = (time.perf_counter()-start)*1000
        start = time.perf_counter()
        outputs = {name: self.model.get_output(name).numpy() for name, _, _ in self.pipeline.outputs}
        timings['native_get_output_ms'] = (time.perf_counter()-start)*1000
        return outputs

    def detect(self, encoded, prompt, threshold, timings):
        import cv2
        import numpy as np

        if not isinstance(encoded, str):
            raise ValueError('Invalid image_base64')
        start = time.perf_counter()
        raw = base64.b64decode(encoded, validate=True)
        timings['image_base64_decode_ms'] = (time.perf_counter()-start)*1000
        start = time.perf_counter()
        try:
            image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
        except cv2.error:
            raise ValueError('Cannot decode image or image exceeds pixel limit') from None
        if image is None or image.size == 0:
            raise ValueError('Cannot decode image')
        timings['image_decode_ms'] = (time.perf_counter()-start)*1000
        started = time.perf_counter()
        values, ids = self.pipeline.prepare(image, prompt, timings)
        timings['prepare_total_ms'] = (time.perf_counter()-started)*1000
        outputs = self.run(values, timings)
        start = time.perf_counter()
        result = self.pipeline.finish(outputs, ids, image, threshold, False, timings)
        timings['finish_total_ms'] = (time.perf_counter()-start)*1000
        result.update(prompt=prompt, elapsed_ms=(time.perf_counter()-started)*1000)
        return result


def send(channel, data):
    channel.sendall((json.dumps(data, allow_nan=False)+'\n').encode())


def serve(channel, model, tokenizer, device):
    detector = Detector(model, tokenizer, device)
    send(channel, {'ready': True})
    with channel.makefile('rb') as stream:
        for line in stream:
            timings = {}
            try:
                result = detector.detect(*json.loads(line), timings)
            except ValueError as exc:
                send(channel, {'error': str(exc)})
            else:
                send(channel, {'result': result, 'timings': timings})


class Worker:
    """Keep SDK logs separate from replies and bound waits on a stalled NPU."""
    def __init__(self, model, tokenizer, device, timeout):
        self.channel, child = socket.socketpair()
        self.channel.settimeout(timeout)
        self.stream = self.channel.makefile('rb')
        with child:
            fd = child.fileno()
            self.process = subprocess.Popen(
                [sys.executable, '-u', str(Path(__file__).resolve()), str(fd),
                 str(model), str(tokenizer), str(device)], pass_fds=(fd,))
        if not self.exchange().get('ready'):
            self.close()
            raise RuntimeError('DINO worker failed to initialize')

    def exchange(self, request=None):
        try:
            if request is not None:
                send(self.channel, request)
            return json.loads(self.stream.readline())
        except (OSError, ValueError) as exc:
            self.close()
            raise RuntimeError('DINO worker timed out or exited, restart service') from exc

    def detect(self, encoded, prompt, threshold, timings):
        start = time.perf_counter()
        reply = self.exchange([encoded, prompt, threshold])
        timings['worker_roundtrip_ms'] = (time.perf_counter()-start)*1000
        if 'error' in reply:
            raise ValueError(reply['error'])
        timings.update(reply['timings'])
        return reply['result']

    def close(self):
        self.stream.close()
        self.channel.close()
        try:
            self.process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()


if __name__ == '__main__':
    with socket.socket(fileno=int(sys.argv[1])) as channel:
        serve(channel, sys.argv[2], sys.argv[3], int(sys.argv[4]))
