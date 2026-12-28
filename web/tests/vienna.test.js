import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Group,Texture} from 'three'
import {siegeWorks} from '../src/vienna-siege.js'
import {tableWeapons} from '../src/vienna-weapons.js'
import {runner} from '../src/vienna-runner.js'
import {battleMusic,viennaScore} from '../src/music.js'

test('Vienna scenery stays in the two central 2x2 blocks and rests on the field',()=>{
  const scene=new Group()
  siegeWorks(scene,new Texture(),new Texture())
  assert.deepEqual(scene.children.filter(o=>o.name).map(o=>o.position.x),[-2,2])
  for(const o of scene.children){
    const {min,max}=new Box3().setFromObject(o,true)
    const msg=o.name+' '+JSON.stringify({min,max})
    assert.ok(min.x>=o.position.x-1 && max.x<=o.position.x+1,msg)
    assert.ok(min.z>=-1 && max.z<=1,msg)
    assert.ok(Math.abs(min.y)<.004 && max.y<1,msg)
  }
})

test('The shashka and strung bow rest beside the board, clear of its rail',()=>{
  const desk=new Group()
  tableWeapons(desk,new Texture())
  assert.deepEqual(desk.children.map(o=>o.name),['Shashka','Ottoman bow'])
  for(const [index,item] of desk.children.entries()){
    const {min,max}=new Box3().setFromObject(item,true)
    const msg=item.name+' '+JSON.stringify({min,max})
    assert.ok(index===0?max.x < -5.31:min.x > 5.31,msg)
    assert.ok(min.x > -7.9 && max.x < 7.9 && min.z > -3.7 && max.z < 2.6,msg)
    assert.ok(min.y>=0 && min.y<.012,msg)
  }
})

test('Both ends of each runner hang outside the table without crossing the center',()=>{
  for(const side of [-1,1]){
    const p=runner(side).attributes.position
    let front=0,flank=0
    for(let i=0;i<p.count;i++){
      const x=side*p.getX(i),y=p.getY(i),z=p.getZ(i)
      assert.ok(x>0 && y>-7.1,[x,y,z].join(','))
      if(y<0)assert.ok(x>11 || z>9.183)
      if(x>11)flank=Math.min(flank,y)
      if(z>9.183)front=Math.min(front,y)
    }
    assert.ok(front<-3 && flank<-3)
  }
})

test('Vienna loops one local recording and pauses it while muted or hidden',()=>{
  const win=new EventTarget(),doc=new EventTarget()
  let track,count=0
  win.Audio=class{
    constructor(){track=this;count++;this.paused=true}
    async play(){this.paused=false}
    pause(){this.paused=true}
  }
  const mix={createGain:()=>({gain:{},connect(){}}),createMediaElementSource:()=>({connect(){}})}
  const music=battleMusic(win,doc,viennaScore)
  music.mix(mix,{},true)
  music.playback(true)
  assert.equal(track.src,'art/vienna/siege-of-vienna.mp3')
  assert.equal(track.loop,true)
  assert.equal(track.paused,false)
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(track.paused,true)
  doc.hidden=false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(track.paused,false)
  music.mix(mix,{},false)
  assert.equal(track.paused,true)
  assert.equal(count,1)
})
