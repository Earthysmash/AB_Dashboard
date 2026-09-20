# X2 Ultra v1.3.0 pose viewer

The dashboard now renders the supplied **x2_ultra.urdf** and its 39 visual STL meshes, replacing the procedural cylinder figure. It preserves all 1,865,388 triangles, visual origins, scales, material colours, joint axes, and the complete 40-joint hierarchy (31 movable, 9 fixed). Geometry is indexed for storage; smooth vertex normals are regenerated. No collision geometry is substituted for the visual meshes.

## Live synchronization

Open Topics and inspect these bindings:

- **Robot joints (named / all)** accepts standard `sensor_msgs/msg/JointState` with equal-length `name` and `position` arrays, or named AIMDK `JointStateArray.joints` entries.
- **X2 arms / legs / waist / head** automatically bind the discovered `/aima/hal/joint/{arm,leg,waist,head}/state` topics. Each entry has `name` and `position` in radians. Names with or without the URDF `_joint` suffix are accepted. Unnamed group arrays use the vendor-documented group order only when the array length matches. Unknown arbitrary names are not assigned to guessed joints.
- Named/all-joint auto-selection takes precedence over automatic body-group bindings. Each group can also be selected explicitly, including its SOC source. Duplicate sources require a choice, as with the other sensor panels.
- Joint subscriptions request a 33 ms throttle independently of image throttling. Actual delivery frequency depends on publishers, QoS and the bridge. The viewer renders at up to 30 fps and applies approximately 45 ms of smoothing. This is visualization, not a real-time control loop.
- Live mode follows received positions only. Pressing a gesture button does not invent a pose. The same feedback path covers gestures and walking.
- Each joint has a freshness timestamp. Missing joints remain neutral until first reported; previously reported joints hold their last position when stale. After 1.5 seconds without fresh joint data the status explicitly reports stale data. Partial groups show the number of fresh joints rather than claiming the entire model is synchronized.
- The original X2 Ultra has an inactive head-pitch actuator according to AIMDK. The URDF still contains this joint; a missing pitch report can therefore leave the count below 31. No head-pitch motion is fabricated.
- Optional **Robot base pose** accepts `nav_msgs/msg/Odometry` only when its child frame is exactly `base_link` or `pelvis`. It adds relative root displacement and quaternion orientation, with the camera following the robot. Without this stream the root stays fixed while the legs and other joints still articulate. No chest IMU is mistaken for a pelvis transform. Arbitrary child frames require a verified TF conversion upstream.

Demo uses the same real geometry with illustrative joint-space gestures. These are not vendor motion trajectories. Leaving Demo clears simulated pose state. A2 does not display the X2 model as if it were an A2 model.

The [official AIMDK joint interface](https://x2-aimdk.agibot.com/en/latest/Interface/control_mod/joint_control.html) documents body-group feedback, array order, radians, and BEST_EFFORT / TRANSIENT_LOCAL QoS. Check the installed bridge's compatibility if topics are discovered but no feedback arrives. A ROS bridge must also have the appropriate AIMDK message definitions available.

## Assets and offline operation

Assets reside in `assets/x2-ultra-v1.3.0/`. The original URDF and Mulan PSL v2 license are included. Mesh JavaScript packages are generated from the supplied STL files and contain positions and indices, not hand-built approximations. `model.js` records each source mesh's SHA-256 and triangle count. Script loading works when double-clicking the HTML, without a running asset server or runtime CDN requests.

Three.js 0.160.1 is vendored in `js/vendor/`, with its MIT license. Its [WebGL renderer](https://threejs.org/docs/pages/WebGLRenderer.html) supplies GPU rendering. The viewer reports asset or WebGL errors rather than silently falling back to the old figure. Full CAD assets are relatively large and may take several seconds to load on slower machines.

Regenerate assets with Node.js and the `xml-js` package available:

```text
node tools/build-x2-model.cjs PATH_TO_X2_URDF-v1.3.0
```

`XML_JS_MODULE` can point at an existing installed xml-js module directory. Run `node tools/test-model.cjs` with Playwright and Microsoft Edge installed; `PLAYWRIGHT_MODULE` can point at an existing Playwright module directory.

Offline checks verified mesh loading, full joint hierarchy, wrist displacement from shoulder rotation, knee rotation, AIMDK group decoding, malformed-frame rejection, stale-state display, and Demo/Live isolation. They do not establish that a physical robot is connected or that its currently installed firmware publishes matching messages.
