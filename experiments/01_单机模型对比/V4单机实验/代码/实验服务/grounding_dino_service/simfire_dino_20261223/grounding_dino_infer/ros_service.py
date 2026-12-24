"""RoboPi DINO ROS 服务；直接复用pytcim worker，不启动 HTTP。"""
import os
os.environ.setdefault('OPENCV_IO_MAX_IMAGE_PIXELS', '16777216')
import argparse
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
import math
from pathlib import Path
import queue
from engine import Worker
import time

from ros_transport import Assembly, packets, qos, TOPIC


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', type=Path, required=True)
    parser.add_argument('--tokenizer', type=Path, required=True)
    parser.add_argument('--device', type=int, default=0)
    parser.add_argument('--timeout', type=float, default=60.)
    parser.add_argument('--topic', default=TOPIC)
    args = parser.parse_args()
    import rclpy
    from rclpy.node import Node
    from std_msgs.msg import String
    with closing(Worker(args.model, args.tokenizer, args.device, args.timeout)) as worker:
        rclpy.init(args=[])
        node = Node('dino_model_service')
        publisher = node.create_publisher(String, args.topic+'/reply', qos())
        frames = Assembly(timeout=10, limit=4)
        responses = queue.Queue()
        busy = False
        pool = ThreadPoolExecutor(max_workers=1)

        def send(identity, result):
            for part in packets(identity, result):
                publisher.publish(String(data=part))

        def infer(identity, request, received):
            try:
                ttl = request['ttl_s']
                if type(ttl) not in (int, float) or not math.isfinite(ttl) or not 0 < ttl <= 120:
                    raise ValueError('invalid TTL')
                if time.monotonic()-received > ttl:
                    raise TimeoutError('request expired')
                prompt, threshold = request['prompt'], request.get('threshold', .35)
                if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4096:
                    raise ValueError('invalid prompt')
                if type(threshold) not in (int, float) or not math.isfinite(threshold) or not 0 <= threshold <= 1:
                    raise ValueError('invalid threshold')
                result = worker.detect(request['image_base64'], prompt, threshold, {})
                responses.put((identity, dict(ok=True, result=result)))
            except Exception as exc:
                responses.put((identity, dict(ok=False, error=type(exc).__name__+': '+str(exc))))

        def receive(message):
            nonlocal busy
            try:
                assembled = frames.receive(message.data)
                if assembled is None:
                    return
                identity, request, received = assembled
                if request.get('op') == 'health':
                    send(identity, dict(ok=True, result=dict(ready=worker.process.poll() is None,
                         busy=busy, worker_pid=worker.process.pid, transport='ros')))
                elif request.get('op') != 'detect':
                    send(identity, dict(ok=False, error='invalid operation'))
                elif busy:
                    send(identity, dict(ok=False, error='busy; model request already running'))
                else:
                    busy = True
                    pool.submit(infer, identity, request, received)
            except (ValueError, KeyError, TypeError) as exc:
                node.get_logger().warning('Rejected DINO packet: '+str(exc))

        def complete():
            nonlocal busy
            while not responses.empty():
                identity, result = responses.get_nowait()
                busy = False
                send(identity, result)

        node.create_subscription(String, args.topic+'/request', receive, qos())
        node.create_timer(.01, complete)
        print('DINO ROS ready: '+args.topic+' (no HTTP listener)', flush=True)
        try:
            rclpy.spin(node)
        except (KeyboardInterrupt, rclpy.executors.ExternalShutdownException):
            pass
        finally:
            pool.shutdown(wait=True)
            node.destroy_node()
            rclpy.try_shutdown()


if __name__ == '__main__':
    main()
