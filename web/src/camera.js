// Adapted from War of Light, src/boardCamera.ts. The left button is free for orbit in the preview.
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export const minElevationDegrees = 20

// Frame the council table in landscape and preserve the widest corner
// preset when the viewport is narrower than the board.
export function peipusZoomLimit(aspect){
  return Math.max(38,35/aspect)
}

export const rankAngles = [minElevationDegrees, 41, 77]

export function rankView(camera, nearestRankZ, degrees) {
  const elevation = T.MathUtils.degToRad(degrees)
  const halfFov = T.MathUtils.degToRad(camera.fov / 2)
  // The standards extend further to the right than the bases. Place the
  // target beyond the row so a strip of the battlefield remains visible.
  const offset = 1.3 * Math.sin(T.MathUtils.degToRad(minElevationDegrees)) / Math.sin(elevation)
  const look = new T.Vector3(.12, .8, nearestRankZ - offset)
  const depth = (nearestRankZ - look.z) * Math.cos(elevation) + .85 * Math.sin(elevation)
  const distance = depth + Math.max(2.2, 5.32 / camera.aspect) / Math.tan(halfFov)
  return {elevation, distance, look}
}

export class BoardCamera extends OrbitControls {
  held = new Set()
  step = new T.Vector3()

  constructor(camera,canvas){
    super(camera,canvas)
    this.setView()
    this.minPolarAngle=.001
    this.maxPolarAngle=T.MathUtils.degToRad(90-minElevationDegrees)
    this.minDistance=1.15
    this.maxDistance=70
    this.enableDamping=true
    this.dampingFactor=.15
    this.addEventListener('start',event=>{if(!event.keyboard)this.dragging=true})
    this.addEventListener('end',()=>{this.dragging=false})
    this.screenSpacePanning=false
    this.rotateSpeed=.73
    this.zoomSpeed=1.12
    this.mouseButtons.MIDDLE=T.MOUSE.ROTATE
    const keys=['KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown']
    document.addEventListener('keydown',e=>{
      if(!keys.includes(e.code)||e.metaKey||e.ctrlKey||e.altKey||e.target?.tagName==='INPUT')return
      e.preventDefault()
      this.held.add(e.code)
    })
    document.addEventListener('keyup',e=>this.held.delete(e.code))
    window.addEventListener('blur',()=>this.held.clear())
  }

  setView(order=false,replay=false,armySize=20){
    this.view={order,replay,armySize}
    const limit=replay?Infinity:T.MathUtils.degToRad(67.5)
    this.minAzimuthAngle=-limit
    this.maxAzimuthAngle=limit
    // OrbitControls transforms the camera offset into this frame before
    // clamping. Centre it on the seat so even a fast drag cannot cross the
    // +/-PI seam and escape the Order's sector for a frame.
    this._quat.setFromAxisAngle(this.object.up,order?Math.PI:0)
    this._quatInverse.copy(this._quat).invert()
  }

  // Presets and keyboard panning use the world heading, not seat coordinates.
  getAzimuthalAngle(){
    const p=this.object.position
    return Math.atan2(p.x-this.target.x,p.z-this.target.z)
  }
  // Both ends of the sight line travel together, so the orbit target
  // always projects to the centre, even after zooming or rolling.
  translate(x, y) {
    this.step.set(x,0,-y).applyAxisAngle(this.object.up, this.getAzimuthalAngle())
    this.target.add(this.step)
    this.object.position.add(this.step)
  }

  // OrbitControls calls update from each pointer event. Accumulate the
  // deltas and integrate once per frame so mouse polling rate can't
  // change the camera's inertia.
  update(dt) {
    if(this.dragging && this.enableDamping)return false
    return super.update(dt)
  }

  advance(dt) {
    if (this.held.size) {
      const pressed = (key, arrow) => Number(this.held.has(key) || this.held.has(arrow))
      const x = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft')
      const y = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown')
      const speed = (this.getDistance() * 0.42 * dt) / Math.max(1, Math.hypot(x, y))
      if (x || y) {
        this.dispatchEvent({ type: 'start', keyboard:true })
        this.translate(x * speed, y * speed)
      }
    }
    this.dampingFactor=1-Math.pow(.85,60*dt)
    return super.update(dt)
  }

}

// Keep the camera on the near side of the opposing deployment, including
// after focusing or panning. Translate the pivot with it to preserve yaw.
export function constrainView(camera, pivot, {order=false,replay=false,armySize=20}={}, maxHeight=.85) {
  const x = T.MathUtils.clamp(pivot.x,-5,5)-pivot.x
  const y = T.MathUtils.clamp(pivot.y,0,maxHeight)-pivot.y
  const side=order?-1:1
  const front=armySize===40?-1.5:-3.5
  const pan=T.MathUtils.clamp(pivot.z,-5,5)-pivot.z
  const z=replay?pan:side*Math.max(front+.34-side*camera.position.z,side*pan)
  if(!x && !y && !z) return
  pivot.x+=x; pivot.y+=y; pivot.z+=z
  camera.position.x+=x; camera.position.y+=y; camera.position.z+=z
}
