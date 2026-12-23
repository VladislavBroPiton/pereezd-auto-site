function canvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;
 const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='white';x.fillRect(0,0,w,h);return x
}
function crop(c,x,y,w,h,px=0,py=0){
 const t=canvas(w+px*2,h+py*2);t.drawImage(c,x,y,w,h,px,py,w,h);return t.canvas
}
function deskew(img){
 const {width:w,height:h}=img,x=canvas(w,h);x.drawImage(img,0,0);
 const frame=x.getImageData(0,0,w,h),d=frame.data,hist=new Uint32Array(256);
 for(let i=0;i<d.length;i+=4)hist[d[i]]++;
 function pct(p){let k=w*h*p;for(let i=0;i<256;i++)if((k-=hist[i])<=0)return i}
 const lo=pct(.0025),hi=pct(.85),xs=[],ys=[];
 for(let i=0;i<w*h;i++){
 const v=(d[4*i]-lo)*255/Math.max(1,hi-lo);d[4*i]=d[4*i+1]=d[4*i+2]=v;
 if(v<145&&!(i%2)&&!(Math.floor(i/w)%2)){xs.push(i%w);ys.push(Math.floor(i/w))}
 }
 let best=-1,angle=0;
 for(let a=-10;a<=10;a+=.25){
 const slope=Math.tan(a*Math.PI/180),m=new Uint32Array(w+h);
 for(let i=0;i<xs.length;i++)m[Math.round((ys[i]-xs[i]*slope+w/2)/2)]++;
 let score=0;for(const n of m)score+=n*n;
 if(score>best){best=score;angle=a}
 }
 x.putImageData(frame,0,0);
 const t=canvas(w,h);t.translate(w/2,h/2);t.rotate(-angle*Math.PI/180);t.drawImage(x.canvas,-w/2,-h/2);
 return t.canvas
}
// Contrast and scale retries only. Never edit the recognized characters.
function regions(c,threshold=145){
 const {width:w,height:h}=c,d=c.getContext('2d').getImageData(0,0,w,h).data;
 const ink=(x,y)=>d[4*(y*w+x)]<threshold&&(threshold===145||x>w*.05&&x<w*.95);
 const bands=[];let end=-9;
 for(let y=0;y<h;y++){
 let n=0;for(let i=0;i<w;i++)if(ink(i,y))n++;
 if(n<w*.03)continue;
 if(y-end>4)bands.push([y,y]);bands.at(-1)[1]=end=y
 }
 const boxes=[];
 for(const [a,b] of bands){
 if(b-a<8)continue;
 const chunks=[];let prev=-w;
 for(let i=0;i<w;i++){
 let n=0;for(let y=a;y<=b;y++)if(ink(i,y))n++;
 if(n<2)continue;
 if(i-prev>Math.max(25,w*(threshold===145 ? .03 : .08)))chunks.push([i,i,0]);
 const p=chunks.at(-1);p[1]=prev=i;p[2]++
 }
 if(!chunks.length)continue;
 const [l,r]=chunks.sort((a,b)=>b[2]-a[2])[0];
 if(r-l>w*.46)boxes.push({l,r,a,b})
 }
 for(let i=1;i<boxes.length;i++){
 const p=boxes[i-1],q=boxes[i],width=p.r-p.l;
 if(Math.abs(p.l-q.l)<width*.035&&Math.abs(p.r-q.r)<width*.035&&q.a-p.b<width*.14)
 return [p,q].map(({l,r,a,b})=>crop(c,l-3,a-5,r-l+7,b-a+11,15,12))
 }
}
export async function makeGrid(src){
 const img=new Image();img.src=src;await img.decode();
 const c=deskew(img);
 const pair=regions(c)||regions(c,240);
 if(!pair)return null;
 const line=pair[1],step=(line.width-34)/44;
 const g=canvas(576,444);

 for(let i=0;i<9;i++){
 const x=(i%3)*192,y=Math.floor(i/3)*148;

 g.drawImage(line,17+i*step,0,step,line.height,x+96-step*1.1,y+74-line.height*1.1,step*2.2,line.height*2.2);
 }
 const packed=canvas(288,300);
 for(let i=0;i<9;i++){
  const col=i%3,row=Math.floor(i/3);
  packed.drawImage(g.canvas,col*192+53,row*148+14,86,120,col*96+19,row*100+10,58,80);
 }
 return packed.canvas.toDataURL('image/png');
}
