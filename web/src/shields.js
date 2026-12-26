import * as T from 'three'
import {armPose} from './resting-arm.js'

const tilt=Math.PI/9
const contact=new T.Vector3(.066,.47,.024)
const hand=new T.Vector3(-.026,.692,.096)
const carry=new T.Quaternion().setFromEuler(new T.Euler(0,-.24,tilt,'YXZ'))

// Files run A to J from the player's left for both armies.
const standardFiles={1:[2,5],'-1':[2,6]}
export function formationRole(side,rank,file){
  if(rank%2===1)return rank===3 && standardFiles[side].includes(file)?'banner':'spear'
  return 'carried'
}

export function fitShield(shield,drawn=false){
  shield.quaternion.copy(carry)
  shield.position.copy(hand).sub(contact.clone().applyQuaternion(carry))
  // Leave room beside the free hand for a horizontal blade during idle motion.
  if(drawn)shield.position.x-=.008
  return shield
}

// Apply the shared forearm pose once to the front rank.
export async function shieldArm(model,name,load=url=>new T.FileLoader().setResponseType('arraybuffer').loadAsync(url)){
  let geometry
  model.traverse(o=>{if(o.material?.name.startsWith('tripo_'))geometry=o.geometry})
  const path=new URL('../art/'+name+'-carried.bin?v=16',import.meta.url)
  const setBanner=armPose(geometry,await load(path.href))
  setBanner(false)
  return setBanner
}

export function equipShield(model,pose='carried'){
  const shield=model.getObjectByName('TowerShield')
  shield.visible=pose!=='banner'
  const sword=model.getObjectByName('Drawn sword')
  if(sword){
    sword.visible=shield.visible
    const guard=model.getObjectByName('Guard')
    if(guard)guard.visible=!sword.visible
  }
  if(shield.visible)fitShield(shield,!!sword)
  const glove=model.getObjectByName('Gauntlet')
  // The separate finger plates were sculpted around the banner pole.
  if(glove)glove.visible=pose==='banner'
}
