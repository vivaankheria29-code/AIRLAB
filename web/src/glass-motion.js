// Native adaptations of React Bits Glare Hover, Blur Text and Click Spark.
// Keep the Three.js canvas and gesture targets independent of the effects.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const ease = 'cubic-bezier(.18,.82,.22,1)';

export function revealTitle(title) {
  if (reduced.matches) return;
  const words = title.textContent.split(/(\s+)/);
  let i = 0;
  title.replaceChildren(...words.map(word => {
    if (!word.trim()) return word;
    const span = document.createElement('span');
    span.textContent = word;
    span.style.display = 'inline-block';
    span.style.maxWidth = '100%';
    span.animate([
      {opacity:0, filter:'blur(9px)', transform:'translateY(.3em)'},
      {opacity:1, filter:'blur(0)', transform:'translateY(0)'}
    ], {duration:540, delay:Math.min(i++,5)*58, easing:ease, fill:'backwards'});
    return span;
  }));
}

const controls = '#landing button,#gallery button,.modern-workbench button,#spatial-toolbar button,.modern-dialog button,#spatial-settings button';
document.addEventListener('pointerover', event => {
  if (reduced.matches) return;
  const button = event.target.closest(controls);
  if (!button || button.disabled || button.contains(event.relatedTarget)) return;
  const rect = button.getBoundingClientRect();
  button.style.setProperty('--sweep',event.clientX > rect.left+rect.width/2 ? 'reverse' : 'normal');
});

document.addEventListener('click', event => {
  if (reduced.matches) return;
  const button = event.target.closest(controls);
  if (!button || button.disabled) return;
  const rect = button.getBoundingClientRect();
  const x = event.detail ? event.clientX : rect.left+rect.width/2;
  const y = event.detail ? event.clientY : rect.top+rect.height/2;
  const burst = document.createElement('div');
  burst.className = 'glass-spark';
  burst.setAttribute('aria-hidden','true');
  burst.style.left = x+'px';
  burst.style.top = y+'px';
  document.body.append(burst);
  for(let i=0;i<9;i++){
    const ray = document.createElement('i');
    burst.append(ray);
    const angle = 'rotate('+(i*40+12)+'deg)';
    ray.animate([
      {transform:angle+' translateX(6px) scaleX(.3)',opacity:0},
      {transform:angle+' translateX(18px)',opacity:1,offset:.22},
      {transform:angle+' translateX(46px) scaleX(.1)',opacity:0}
    ],{duration:470,easing:'ease-out',fill:'forwards'});
  }
  setTimeout(()=>burst.remove(),520);
},true);
