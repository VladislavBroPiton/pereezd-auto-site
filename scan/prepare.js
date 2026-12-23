// Analyse a thumbnail, then resample the source once. Keep the inverse for evidence overlays.
function surface(w,h){
  const c=document.createElement('canvas');
  c.width=Math.ceil(w);c.height=Math.ceil(h);return c;
}
export function preparePhoto(source,{keepFrame=false}={}){
  const W=source.width,H=source.height,s=Math.min(1,720/Math.max(W,H));
  const preview=surface(W*s,H*s),w=preview.width,h=preview.height;
  const ctx=preview.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,w,h);
  const bytes=ctx.getImageData(0,0,w,h).data,g=new Uint8Array(w*h),hist=new Uint32Array(256);
  for(let i=0;i<g.length;i++){
    g[i]=(bytes[i*4]*54+bytes[i*4+1]*183+bytes[i*4+2]*19)>>8;
    hist[g[i]]++;
  }
  function percentile(f){
    let n=g.length*f;
    for(let i=0;i<256;i++)if((n-=hist[i])<=0)return i;
    return 255;
  }
  const white=percentile(.92),dark=percentile(.005);
  const points=[],paper=[];
  const threshold=Math.max(95,white*.76);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,v=g[i];
    if(v>=threshold)paper.push(i);
    if(x<4||y<4||x>=w-4||y>=h-4)continue;
    // Prefer narrow strokes to long page edges or a solid table background.
    if(v<white-18&&((g[i-4]>v+18&&g[i+4]>v+18)||(g[i-4*w]>v+18&&g[i+4*w]>v+18)))points.push(i);
  }
  const bins=new Uint32Array(2*(w+h)+5),step=Math.max(1,Math.ceil(points.length/24000));
  function score(degrees){
    const a=degrees*Math.PI/180,u=Math.sin(a),v=Math.cos(a);
    bins.fill(0);let total=0;
    for(let j=0;j<points.length;j+=step){
      const i=points[j],k=w+h+Math.round((i%w)*u+Math.floor(i/w)*v);
      total+=bins[k]++;
    }
    return total;
  }
  let angle=0,best=score(0),base=best;
  if(points.length>180){
    for(const axis of [0,90])for(let t=-15;t<=15;t++){
      const n=score(axis+t);
      if(n>best){best=n;angle=axis+t}
    }
    const coarse=angle;
    for(let d=-.8;d<1;d+=.2){
      const n=score(coarse+d);
      if(n>best){best=n;angle=coarse+d}
    }
    if(best<base*1.14||Math.abs(angle)<.65)angle=0;
    if(Math.abs(angle-90)<.65)angle=90;
  }
  const a=angle*Math.PI/180,c=angle===90?0:Math.cos(a),r=Math.sin(a);
  let left=Math.min(0,W*c)+Math.min(0,-H*r),top=Math.min(0,W*r)+Math.min(0,H*c);
  let right=left+Math.abs(W*c)+Math.abs(H*r),bottom=top+Math.abs(W*r)+Math.abs(H*c);
  let cropped=false;
  if(!keepFrame&&paper.length>g.length*.22&&paper.length<g.length*.97){
    let l=Infinity,t=Infinity,b=-Infinity,e=-Infinity;
    for(const i of paper){
      const x=(i%w)*W/w,y=Math.floor(i/w)*H/h;
      const X=c*x-r*y,Y=r*x+c*y;
      l=Math.min(l,X);e=Math.max(e,X);t=Math.min(t,Y);b=Math.max(b,Y);
    }
    const pad=Math.max(8,Math.min(W,H)*.018);
    if((e-l)*(b-t)>.25*W*H&&(e-l+2*pad)*(b-t+2*pad)<.91*(right-left)*(bottom-top)){
      left=Math.max(left,l-pad);right=Math.min(right,e+pad);
      top=Math.max(top,t-pad);bottom=Math.min(bottom,b+pad);cropped=true;
    }
  }
  const contrast=white-dark>24&&(white<224||dark>65);
  if(!angle&&!cropped&&!contrast){
    preview.width=preview.height=0;
    return {canvas:source,angle,cropped,contrast,restore(lines,flip){
      if(flip)for(const line of lines)for(const box of [line,...(line.vinSymbols||[])]){
        box.x=1-box.x-box.w;box.y=1-box.y-box.h;
      }
    }};
  }
  left=Math.floor(left);top=Math.floor(top);
  const canvas=surface(right-left,bottom-top),out=canvas.getContext('2d',{willReadFrequently:true});
  out.fillStyle='white';out.fillRect(0,0,canvas.width,canvas.height);
  out.setTransform(c,r,-r,c,-left,-top);
  out.drawImage(source,0,0);
  const inverse=out.getTransform().inverse();
  if(contrast){
    const frame=out.getImageData(0,0,canvas.width,canvas.height),p=frame.data;
    const gain=Math.min(2.4,235/(white-dark));
    for(let i=0;i<p.length;i+=4)for(let k=i;k<i+3;k++)p[k]=(p[k]-white)*gain+248;
    out.putImageData(frame,0,0);
  }
  preview.width=preview.height=0;
  function restore(lines,flip){
    function map(box){
      const xs=[],ys=[];
      for(let x of [box.x,box.x+box.w])for(let y of [box.y,box.y+box.h]){
        const p=inverse.transformPoint({x:(flip?1-x:x)*canvas.width,y:(flip?1-y:y)*canvas.height});
        xs.push(Math.min(1,Math.max(0,p.x/W)));ys.push(Math.min(1,Math.max(0,p.y/H)));
      }
      box.x=Math.min(...xs);box.y=Math.min(...ys);
      box.w=Math.max(...xs)-box.x;box.h=Math.max(...ys)-box.y;
    }
    for(const line of lines){map(line);for(const symbol of line.vinSymbols||[])map(symbol)}
  }
  return {canvas,angle,cropped,contrast,restore};
}
