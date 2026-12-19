// Full-window layered cloud assets, shared with the landing page.
export class AppSky {
  constructor(){
    this.canvas=document.createElement('div');this.canvas.id='app-sky';this.canvas.setAttribute('aria-hidden','true');
    this.canvas.innerHTML='<div class="sky-cloud sky-cloud-far"></div><div class="sky-cloud sky-cloud-middle"></div><div class="sky-cloud sky-cloud-near"></div>';
    document.body.prepend(this.canvas);
  }
  render(){}
  dispose(){this.canvas.remove();}
}