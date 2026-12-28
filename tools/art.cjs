'use strict';
// Export the original application mark and library art using Chromium's canvas.
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync, mkdtempSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
app.setPath('userData', mkdtempSync(join(tmpdir(), 'emotify-art-')));

async function draw(type, width, height, svg) {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  const mark = new Image();
  mark.src = svg;
  await mark.decode();
  const g = (x,y,w,h,colors) => {
    const grad = c.createLinearGradient(x,y,w,h);
    colors.forEach((v,i) => grad.addColorStop(i / (colors.length - 1),v));
    return grad;
  };
  function glow(x,y,r,color) {
    const grad = c.createRadialGradient(x,y,0,x,y,r);
    grad.addColorStop(0,color);
    grad.addColorStop(1,color.slice(0,7) + '00');
    c.fillStyle = grad;
    c.fillRect(x-r,y-r,2*r,2*r);
  }
  function emblem(x,y,size) {
    c.save();
    c.shadowColor = '#020a1bab';
    c.shadowBlur = size*.20;
    c.shadowOffsetY = size*.12;
    c.drawImage(mark,x-size/2,y-size/2,size,size);
    c.restore();
  }
  function title(x,y,size,center) {
    c.textAlign = center ? 'center' : 'left';
    c.letterSpacing = '-' + size * .012 + 'px';
    c.font = '800 '+size+'px "Avenir Next",Arial,sans-serif';
    c.fillStyle = '#f6faff';
    c.fillText('Emotify',x,y);
    c.fillStyle = g(x-(center?size:0),y,x+size*2,y+size,['#66ffe2','#54cbff','#8c9ffd']);
    c.fillText('Deck',x,y + size * 1.07);
  }
  if (type === 'icon') {
    c.beginPath();
    c.roundRect(24,24,976,976,232);
    c.clip();
    c.fillStyle = g(0,0,700,1100,['#192f4e','#0f203a','#0d1329']);
    c.fillRect(0,0,1024,1024);
    glow(200,40,720,'#27cde522');
    glow(930,990,780,'#3b5eee40');
    emblem(512,492,780);
    c.beginPath();
    c.roundRect(26,26,972,972,231);
    c.lineWidth=7;
    c.strokeStyle='#ffffff25';
    c.stroke();
  } else if (type === 'logo') {
    c.shadowBlur=22;
    c.shadowColor='#080c22aa';
    title(22,166,186,false);
  } else {
    const portrait = type === 'portrait', hero = type === 'hero';
    const x = width * (portrait ? .50 : hero ? .745 : .244);
    const y = height * (portrait ? .323 : hero ? .48 : .50);
    const size = height * (portrait ? .317 : hero ? .48 : .62);
    c.fillStyle = g(0,0,width,height,['#081524','#061228','#151738']);
    c.fillRect(0,0,width,height);
    glow(x-size*.6,y-size*.38,size*1.78,'#128dbea1');
    glow(x+size*.7,y+size*.6,size*1.5,'#4c37fbab');
    glow(x,y,size*.92,'#0a1f47ed');
    for(let i=0;i<64;i++){
      const n = i/63;
      const amp = height*(.15+.32*n);
      const path = new Path2D();
      for(let j=0;j<=640;j++){
        const d=j/640, a=(d*width-x)/size;
        const yy = y + amp*(.64*Math.sin(a*2.35-1.42*n+1)+.52*Math.cos(3.2*a+2*n+1.6)) + (n-.56)*size*.62;
        if(!j) path.moveTo(0,yy); else path.lineTo(d*width,yy);
      }
      c.strokeStyle=g(0,0,width,height,['#62ffe9','#5fcaff','#6468f9','#cf88fa']);
      c.lineWidth=(i%9===1?1.5:.85)*Math.max(1,width/1260);
      c.globalAlpha = .12+.42*Math.pow(.5+.5*Math.sin(n*10+1.6),2);
      c.stroke(path);
    }
    c.globalAlpha=1;
    glow(x,y,size*.74,'#06142ffc');
    if (!portrait) {
      c.fillStyle=hero ? g(0,0,width,0,['#060d20d9','#080e2166','#08122700']) :
        g(width*.23,0,width,0,['#060d2000','#090f21cb','#0d132b33']);
      c.fillRect(0,0,width,height);
    }
    for (const k of [1.32,1.58,1.92]){
      c.beginPath(); c.arc(x,y,k*size/2,0,Math.PI*2);
      c.strokeStyle = '#beebff30'; c.lineWidth = 1.45; c.stroke();
    }
    for(const [angle,r] of [[-.94,.96],[2.5,.79],[-2.8,.66],[.7,.96]]) {
      const px=x+Math.cos(angle)*r*size, py=y+Math.sin(angle)*r*size;
      glow(px,py,22,'#80eaffb0');
      c.beginPath(); c.arc(px,py,3.8,0,Math.PI*2);c.fillStyle='#abfbff';c.fill();
    }
    emblem(x,y,size);
    if(portrait) title(x,650,121,true);
    else if(!hero) title(580,301,140,false);
  }
  const output = document.createElement('canvas');
  output.width = width; output.height = height;
  const ctx = output.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(canvas,0,0,width,height);
  return output.toDataURL(['logo','icon'].includes(type)?'image/png':'image/jpeg',.965).split(',')[1];
}
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show:false, webPreferences:{sandbox:true} });
  await win.loadURL('about:blank');
  const svg = 'data:image/svg+xml;base64,'+readFileSync('app/mark.svg').toString('base64');
  mkdirSync('artwork',{recursive:true});
  for (const args of [['icon',1024,1024],['portrait',600,900],['wide',1200,560],['hero',1920,620],['logo',810,445]]) {
    const data = await win.webContents.executeJavaScript('('+draw.toString()+')(...'+JSON.stringify([...args,svg])+')');
    const file = (args[0]==='icon'?'app/icon.png':'artwork/'+args[0]+(args[0]==='logo'?'.png':'.jpg'));
    writeFileSync(file, Buffer.from(data,'base64'));
    console.log(file);
  }
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
