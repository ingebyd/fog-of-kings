import * as T from 'three'
import {fitGrip} from '../hussar/grip.js'

const V=T.Vector3
export const drop=.011

export function faceForward(root){
  root.rotation.y=-Math.PI/2
  root.updateMatrixWorld(true)
}

export function equip(body){
  const grip=new V(-.145,.606,.166)
  const centre=new V(.169,.598,.164)
  // Cross the chest above the kalkan, keeping the face clear in front view.
  const direction=new V(.74,.62,.27).normalize()
  const up=new V(0,1,0)
  const sockets=[
    fitGrip(body,'Right',grip,direction,new V(-.12,-.13,1),new V(-.28,-.9,-.62),{curl:1.09}),
    fitGrip(body,'Left',centre,up,new V(-.38,0,1),new V(.7,-.94,-.62))
  ]
  // Roll the sabre around the grip so the cutting edge faces the opponent.
  const edge=new V(0,0,1).projectOnPlane(direction).normalize()
  const sabre=new T.Matrix4().makeBasis(direction.clone().cross(edge),direction,edge)
  sabre.setPosition(grip.clone().addScaledVector(up,-drop))
  const shield=new T.Matrix4().makeRotationY(.49)
  shield.setPosition(centre.clone().addScaledVector(up,-drop))
  return {sockets,sabre,shield}
}
