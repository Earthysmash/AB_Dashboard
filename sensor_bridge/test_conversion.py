"""CPU conversion tests with real OpenCV/NumPy; ROS transport is not exercised."""
import ast
import math
from pathlib import Path
from types import SimpleNamespace as NS
import unittest
import cv2
import numpy as np

# Extract the conversion method so this test can run without a ROS installation.
tree = ast.parse(Path(__file__).with_name('sensor_bridge.py').read_text())
method = next(n for n in next(n for n in tree.body if isinstance(n, ast.ClassDef)).body
              if isinstance(n, ast.FunctionDef) and n.name == 'convert')
scope = {'np': np, 'cv2': cv2, 'math': math, 'CompressedImage': NS,
         'point_cloud2': NS(create_cloud_xyz32=lambda header, points: NS(header=header, points=points))}
exec(compile(ast.fix_missing_locations(ast.Module(body=[method], type_ignores=[])), '<conversion>', 'exec'), scope)


class ConversionTests(unittest.TestCase):
    def convert(self, kind, config, msg, frame=None):
        bridge = NS(imgmsg_to_cv2=lambda msg, desired_encoding: frame,
                    cv2_to_imgmsg=lambda frame, encoding: NS(frame=frame, encoding=encoding))
        return scope['convert'](NS(bridge=bridge), kind, config, msg)

    def test_color_resize_and_real_jpeg(self):
        frame = np.full((480, 640, 3), (20, 100, 220), dtype=np.uint8)
        result = self.convert('camera', {'width':320, 'quality':75}, NS(), frame)
        decoded = cv2.imdecode(np.frombuffer(result.data, np.uint8), cv2.IMREAD_COLOR)
        self.assertEqual(decoded.shape, (240, 320, 3))
        self.assertLess(len(result.data), frame.nbytes // 10)
        self.assertLess(np.abs(decoded.astype(float) - (20,100,220)).max(), 5)

    def test_depth_nearest_preserves_invalid_and_units(self):
        frame = np.array([[0,1000,2000,3000],[0,1000,2000,3000]], dtype=np.uint16)
        msg = NS(encoding='16UC1', width=4, height=2, step=10, is_bigendian=True,
                 data=b''.join(row.astype('>u2').tobytes()+b'\x00\x00' for row in frame))
        result = self.convert('depth', {'width':2}, msg, frame)
        self.assertEqual(result.encoding, '16UC1')
        np.testing.assert_array_equal(result.frame, [[0,2000]])

    def test_cloud_padding_endian_and_nan(self):
        data = bytearray(64)
        view = np.ndarray((2,2,3), dtype='>f4', buffer=data, strides=(32,12,4))
        view[:] = [[[1,2,3],[4,5,6]],[[7,8,9],[float('nan'),0,0]]]
        msg = NS(width=2,height=2,point_step=12,row_step=32,data=data,is_bigendian=True,header='lidar',
                 fields=[NS(name=n,datatype=7,offset=i*4) for i,n in enumerate('xyz')])
        result = self.convert('lidar', {'points':4000}, msg)
        self.assertEqual(result.points, [[1,2,3],[4,5,6],[7,8,9]])
        msg.data = data[:20]
        with self.assertRaises(ValueError): self.convert('lidar', {'points':4000}, msg)

    def test_cloud_sample_limit(self):
        frame = np.arange(30000,dtype='<f4').reshape(10000,3)
        msg = NS(width=10000,height=1,point_step=12,row_step=120000,data=frame.tobytes(),is_bigendian=False,header='lidar',
                 fields=[NS(name=n,datatype=7,offset=i*4) for i,n in enumerate('xyz')])
        result = self.convert('lidar', {'points':4000}, msg)
        self.assertLessEqual(len(result.points), 4000)


if __name__ == '__main__': unittest.main()
