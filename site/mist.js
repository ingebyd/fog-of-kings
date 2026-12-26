// Shared WebGL fog: noise functions and a full-canvas layer drawn by one fragment shader.
const NOISE = `precision highp float;varying vec2 v;uniform float t,s;uniform sampler2D k;uniform vec3 lo,hi;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float b(vec2 p){float a=.5,r=0.;for(int i=0;i<5;i++){r+=a*n(p);p=p*2.03+7.1;a*=.5;}return r;}
`

export function layer(cv, main, lo, hi, mask) {
  const gl = cv.getContext('webgl', {alpha:true, premultipliedAlpha:true, antialias:false})
  if (!gl) return () => {}
  const p = gl.createProgram()
  for (const [t, s] of [[gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}'], [gl.FRAGMENT_SHADER, NOISE + main]]) {
    const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return () => {}
  gl.useProgram(p)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(p, 'a')
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  const u = n => gl.getUniformLocation(p, n)
  gl.uniform3fv(u('lo'), lo); gl.uniform3fv(u('hi'), hi)
  if (mask) {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  }
  const ut = u('t'), us = u('s')
  return time => {
    const w = Math.round(Math.min(960, cv.clientWidth * .6)), h = Math.round(w * cv.clientHeight / cv.clientWidth)
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h) }
    if (mask) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask)
    gl.uniform1f(ut, time); gl.uniform1f(us, w / h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
