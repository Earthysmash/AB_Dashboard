#!/usr/bin/env python3
"""Read-only visualization relay. Outputs are NOT navigation/perception inputs."""
import argparse
import json
import math
import time

import cv2
import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, DurabilityPolicy
from sensor_msgs.msg import Image, CompressedImage, PointCloud2
from sensor_msgs_py import point_cloud2
from cv_bridge import CvBridge


class SensorRelay(Node):
    def __init__(self, config):
        super().__init__('dashboard_sensor_relay')
        self.bridge = CvBridge()
        self.handles = []
        inputs = {s.get('input') for s in config.values() if s.get('input')}
        outputs = [s.get('output') for s in config.values() if s.get('input')]
        if inputs.intersection(outputs) or len(outputs) != len(set(outputs)):
            raise ValueError('Output topics must be unique and must not feed any input')
        for kind, settings in config.items():
            if not settings.get('input'): continue
            source, target = settings['input'], settings['output']
            fps = float(settings['fps'])
            if kind not in ('camera', 'depth', 'lidar') or source == target or 'REPLACE' in source:
                raise ValueError('Configure real, distinct input/output topics')
            if not math.isfinite(fps) or not 1 <= fps <= 30:
                raise ValueError('fps must be between 1 and 30')
            if kind != 'lidar' and not 32 <= int(settings['width']) <= 1920:
                raise ValueError('width must be between 32 and 1920')
            if kind == 'camera' and not 20 <= int(settings['quality']) <= 95:
                raise ValueError('JPEG quality must be 20..95')
            if kind == 'lidar' and not 100 <= int(settings['points']) <= 20000:
                raise ValueError('points must be 100..20000')
            qos = QoSProfile(depth=1, reliability=ReliabilityPolicy.RELIABLE if settings.get('reliable') else ReliabilityPolicy.BEST_EFFORT,
                             durability=DurabilityPolicy.VOLATILE)
            output_type = CompressedImage if kind == 'camera' else Image if kind == 'depth' else PointCloud2
            publisher = self.create_publisher(output_type, target, 1)
            slot = {'message': None, 'received': 0.0}

            def receive(msg, slot=slot):
                slot.update(message=msg, received=time.monotonic())

            def process(kind=kind, cfg=settings, slot=slot, publisher=publisher):
                msg = slot['message']; slot['message'] = None
                if msg is None or time.monotonic() - slot['received'] > 1: return
                try:
                    result = self.convert(kind, cfg, msg)
                    result.header = msg.header
                    publisher.publish(result)
                except Exception as exc:
                    self.get_logger().error(f'{kind}: {exc}', throttle_duration_sec=5)

            sub = self.create_subscription(PointCloud2 if kind == 'lidar' else Image, source, receive, qos)
            self.handles.extend([publisher, sub, self.create_timer(1/fps, process)])
            self.get_logger().info(f'{kind}: {source} -> {target}, maximum {fps:g} Hz')

    def convert(self, kind, cfg, msg):
        if kind == 'lidar':
            if msg.width == 0 or msg.height == 0:
                return point_cloud2.create_cloud_xyz32(msg.header, [])
            # Vectorized strided views respect organized-cloud row padding and endian flags.
            fields = {f.name: f for f in msg.fields}
            names = ['x', 'y', 'z']
            types = {7: 'f4', 8: 'f8'}
            if msg.row_step < msg.width * msg.point_step or len(msg.data) < msg.row_step * msg.height:
                raise ValueError('Truncated cloud or invalid row stride')
            columns = []
            stride = max(1, math.ceil(msg.width * msg.height / int(cfg['points'])))
            indices = np.arange(0, msg.width * msg.height, stride)
            for name in names:
                field = fields[name]
                dtype = np.dtype(('>' if msg.is_bigendian else '<') + types[field.datatype])
                if field.offset < 0 or field.offset + dtype.itemsize > msg.point_step:
                    raise ValueError('Invalid field offset')
                data = np.ndarray((msg.height, msg.width), dtype=dtype, buffer=bytes(msg.data),
                                  offset=field.offset, strides=(msg.row_step, msg.point_step))
                columns.append(data[indices // msg.width, indices % msg.width])
            xyz = np.column_stack(columns)
            xyz = xyz[np.isfinite(xyz).all(axis=1)]
            return point_cloud2.create_cloud_xyz32(msg.header, xyz.tolist())
        if kind == 'depth' and msg.encoding not in ('16UC1', '32FC1'):
            raise ValueError('Depth must be 16UC1 millimetres or 32FC1 metres')
        if kind == 'depth':
            dtype = np.dtype(('>' if msg.is_bigendian else '<') + ('u2' if msg.encoding == '16UC1' else 'f4'))
            if msg.width <= 0 or msg.height <= 0 or msg.step < msg.width * dtype.itemsize or len(msg.data) < msg.step * msg.height:
                raise ValueError('Invalid depth dimensions or row stride')
            frame = np.ndarray((msg.height, msg.width), dtype=dtype, buffer=bytes(msg.data), strides=(msg.step, dtype.itemsize))
            frame = frame.astype(dtype.newbyteorder('='), copy=True)
        else:
            frame = self.bridge.imgmsg_to_cv2(msg, desired_encoding='bgr8')
        width = min(int(cfg['width']), frame.shape[1])
        height = max(1, round(frame.shape[0] * width / frame.shape[1]))
        if frame.shape[1] != width:
            frame = cv2.resize(frame, (width, height), interpolation=cv2.INTER_AREA if kind == 'camera' else cv2.INTER_NEAREST)
        if kind == 'depth': return self.bridge.cv2_to_imgmsg(frame, encoding=msg.encoding)
        ok, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, int(cfg['quality'])])
        if not ok: raise ValueError('JPEG encoding failed')
        out = CompressedImage(); out.format = 'bgr8; jpeg compressed bgr8'; out.data = jpeg.tobytes()
        return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True)
    args = parser.parse_args()
    with open(args.config, encoding='utf-8-sig') as stream: config = json.load(stream)
    rclpy.init()
    node = None
    try:
        node = SensorRelay(config)
        rclpy.spin(node)
    except KeyboardInterrupt: pass
    finally:
        if node is not None: node.destroy_node()
        rclpy.shutdown()


if __name__ == '__main__': main()
