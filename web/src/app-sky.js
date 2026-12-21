// Full-window animated sky behind the app, using the same cloud shader as the landing page.
import * as THREE from 'three';
import { LandingClouds } from './clouds.js';

const SKY = 0x145783;

export class AppSky {
  constructor(){
    this.canvas=document.createElement('div');this.canvas.id='app-sky';this.canvas.setAttribute('aria-hidden','true');
    const gl=document.createElement('canvas');gl.className='sky-shader';this.canvas.append(gl);
    document.body.prepend(this.canvas);
    try{
      this.renderer=new THREE.WebGLRenderer({canvas:gl,antialias:false,alpha:false,powerPreference:'low-power'});
      this.renderer.setClearColor(SKY,1);
      this.clouds=new LandingClouds();
    }catch(error){console.warn('Cloud shader unavailable:',error);this.renderer=null;}
  }
  render(now=performance.now()/1000){
    if(!this.renderer||document.body.classList.contains('passthrough-mode'))return;
    // Freeze the sky behind open dialogs; their backdrop blur is expensive enough already.
    if(document.querySelector('.modern-overlay:not([hidden]),#spatial-settings:not([hidden])'))return;
    // Soft clouds don't need full resolution; cap the pixel ratio to keep the shader cheap.
    const r=this.renderer,ratio=Math.min(1,devicePixelRatio||1),w=innerWidth,h=innerHeight;
    if(r.getPixelRatio()!==ratio)r.setPixelRatio(ratio);
    const size=r.getSize(new THREE.Vector2());if(size.x!==w||size.y!==h)r.setSize(w,h,false);
    r.clear();this.clouds.render(r,now,w,h);
  }
  dispose(){this.clouds?.dispose();this.renderer?.dispose();this.canvas.remove();}
}
