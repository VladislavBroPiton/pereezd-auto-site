// Coordinates are normalized. Map a unit square back to the four camera corners.
export function projection([[x,y],[a,b],[c,d],[e,f]]){
  const u=x-a+c-e,v=y-b+d-f,det=(a-c)*(f-d)-(e-c)*(b-d);
  if(Math.abs(det)<.04)return null;
  const g=(u*(f-d)-v*(e-c))/det,h=((a-c)*v-(b-d)*u)/det;
  if(Math.min(1+g,1+h,1+g+h)<.45)return null;
  const A=a*(1+g)-x,B=e*(1+h)-x,C=b*(1+g)-y,D=f*(1+h)-y;
  return (s,t,out=[])=>{
    const z=1+g*s+h*t;
    out[0]=(x+A*s+B*t)/z;out[1]=(y+C*s+D*t)/z;return out;
  };
}
function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
function percentile(values,q){
  values.sort((a,b)=>a-b);return values[Math.floor(q*values.length)];
}
export function corners(p,w,h){
  const rim=[],sample=[];
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const v=p[j*w+i];
    if(!i||!j||i===w-1||j===h-1)rim.push(v);
    if(!(i%4||j%4))sample.push(v);
  }
  const base=percentile(rim,.9),white=percentile(sample,.85);
  if(white-base<40)return;
  const threshold=base+.34*(white-base),best=[-2,-2,-2,-2],q=[];
  let count=0;
  for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
    const n=j*w+i;
    if(p[n]<threshold)continue;
    count++;
    if(Math.min(p[n-1],p[n+1],p[n-w],p[n+w])<threshold)continue;
    const x=i/w,y=j/h,scores=[-x-y,x-y,x+y,y-x];
    for(let k=0;k<4;k++)if(scores[k]>best[k]){best[k]=scores[k];q[k]=[x,y]}
  }
  if(!q.length||q.flat().some(v=>v<.012||v>.988))return;
  let area=0;
  for(let k=0;k<4;k++){
    const [x,y]=q[k],[a,b]=q[(k+1)%4],[c,d]=q[(k+2)%4];
    if((a-x)*(d-b)-(b-y)*(c-a)<.12)return;
    area+=.5*(x*b-y*a);
    // Require a continuous outside edge, not just four bright objects.
    let hits=0;
    for(let t=.05;t<.96;t+=.05){
      const X=x+(a-x)*t,Y=y+(b-y)*t;
      const at=r=>p[Math.floor((Y+r*(a-x))*h)*w+Math.floor((X-r*(b-y))*w)];
      if(at(.022)>=threshold&&at(-.022)<threshold)hits++;
    }
    if(hits<14)return;
  }
  if(area>.88||area<.2||count/(w*h*area)<.69||count/(w*h*area)>1.08)return;
  return q;
}
export function improve(source){
  const W=source.width,H=source.height,scale=Math.min(1,480/Math.max(W,H));
  const w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale));
  const preview=canvas(w,h),ctx=preview.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,w,h);
  const bytes=ctx.getImageData(0,0,w,h).data,p=new Uint8Array(w*h);
  for(let i=0;i<p.length;i++)p[i]=(54*bytes[4*i]+183*bytes[4*i+1]+19*bytes[4*i+2])>>8;
  const q=corners(p,w,h),project=q&&projection(q);
  const map=project?(x,y,out)=>project(1.024*x-.012,1.024*y-.012,out):
    (x,y,out=[])=>{out[0]=x;out[1]=y;return out};
  const dist=([x,y],[a,b])=>Math.hypot((a-x)*W,(b-y)*H);
  const width=project?Math.min(W,Math.round(1.024*Math.max(dist(q[0],q[1]),dist(q[3],q[2])))):W;
  const height=project?Math.min(H,Math.round(1.024*Math.max(dist(q[0],q[3]),dist(q[1],q[2])))):H;
  // Estimate paper brightness independently of the dark text in each cell.
  const N=12,grid=[],pt=[];
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const values=[];
    for(let y=0;y<16;y++)for(let x=0;x<16;x++){
      map((i+x/16)/N,(j+y/16)/N,pt);
      const v=p[Math.floor(pt[1]*h)*w+Math.floor(pt[0]*w)];
      if(v!==undefined)values.push(v);
    }
    grid.push(percentile(values,.82)||255);
  }
  const hi=percentile([...grid],.9),lo=percentile([...grid],.1);
  const light=hi>35&&(hi<222||hi-lo>28&&lo>hi*.27);
  if(!project&&!light)return {canvas:source,map};
  const result=canvas(width,height),out=result.getContext('2d'),frame=out.createImageData(width,height);
  const src=source.getContext('2d').getImageData(0,0,W,H).data,dst=frame.data;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x+.5)/width,v=(y+.5)/height;
    map(u,v,pt);
    const X=Math.max(0,Math.min(W-1,pt[0]*W-.5)),Y=Math.max(0,Math.min(H-1,pt[1]*H-.5));
    const a=Math.floor(X),b=Math.floor(Y),dx=X-a,dy=Y-b;
    const n=(b*W+a)*4,r=a<W-1?4:0,s=b<H-1?4*W:0,o=(y*width+x)*4;
    let paper=255,gain=1;
    if(light){
      const U=Math.max(0,Math.min(N-1,u*N-.5)),V=Math.max(0,Math.min(N-1,v*N-.5));
      const i=Math.min(N-2,Math.floor(U)),j=Math.min(N-2,Math.floor(V)),k=i+N*j;
      const m=U-i,t=V-j;
      paper=Math.max(hi*.4,(1-t)*((1-m)*grid[k]+m*grid[k+1])+t*((1-m)*grid[k+N]+m*grid[k+N+1]));
      gain=Math.min(4,250/paper*(paper>hi+12?1.65:1.08));
    }
    for(let z=0;z<3;z++){
      const l=n+z;
      const value=(1-dy)*((1-dx)*src[l]+dx*src[l+r])+dy*((1-dx)*src[l+s]+dx*src[l+s+r]);
      dst[o+z]=(light?250:255)+(value-paper)*gain;
    }
    dst[o+3]=255;
  }
  out.putImageData(frame,0,0);
  return {canvas:result,map,light,cropped:!!project};
}
export function restorePhoto(lines,map){
  for(const line of lines)for(const box of [line,...(line.vinSymbols||[])]){
    const pts=[];
    for(const x of [box.x,box.x+box.w])for(const y of [box.y,box.y+box.h])pts.push(map(x,y));
    const [xs,ys]=[0,1].map(k=>pts.map(p=>Math.max(0,Math.min(1,p[k]))));
    box.x=Math.min(...xs);box.y=Math.min(...ys);
    box.w=Math.max(...xs)-box.x;box.h=Math.max(...ys)-box.y;
  }
}

