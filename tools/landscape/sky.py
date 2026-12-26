"""Turns a sky photograph (.hdr, sun near the top) into sky.webp and sky-low.webp, and prints
the light it gives, for LIGHT, SKY_GLOW and HORIZON in src/render/sky.ts:

  python3 sky.py <photo.hdr> <public/village>
"""
import cv2,numpy as np,sys
im=cv2.imread(sys.argv[1],cv2.IMREAD_UNCHANGED)[:,:,:3].astype(np.float32)[:,:,::-1]
h,w=im.shape[:2]; half=im[:h//2]
el=np.pi/2-(np.arange(h)+.5)/h*np.pi; dO=(np.pi/h)*(2*np.pi/w)*np.cos(el)
L=half.mean(2); y,x=np.unravel_index(np.argmax(cv2.GaussianBlur(L,(9,9),0)),L.shape)
print('sun el',90-180*(y+.5)/h,'u',(x+.5)/w)
E=(half*(np.sin(el[:h//2])*dO[:h//2])[:,None,None]).sum((0,1)); 
c=np.minimum(half, np.percentile(L,99.0)); Es=(c*(np.sin(el[:h//2])*dO[:h//2])[:,None,None]).sum((0,1))
print('irr total',E,'sky only',Es, 'median',np.median(half.reshape(-1,3),0),'p99',np.percentile(L,99.0),'horizon',half[-20:].mean((0,1)))
# scale: sky-only mean irradiance = pi (mean radiance ~1); encode x/(1+x) then gamma 2
k=np.pi/Es.mean(); X=half*k; X=np.minimum(X,30)
enc=np.sqrt(X/(1+X)); out=(enc*255+np.random.rand(*enc.shape)-.5).clip(0,255).astype(np.uint8)
for name,wide,q in (('sky',4096,90),('sky-low',2048,86)):
    small=cv2.resize(out,(wide,wide//4),interpolation=cv2.INTER_AREA)[:,:,::-1]
    cv2.imwrite(f'{sys.argv[2]}/{name}.webp',small,[cv2.IMWRITE_WEBP_QUALITY,q])
# the haze: the band just above the horizon as a smooth curve round the compass (HORIZON in sky.ts)
band=np.minimum(X[-int(h//2*7/90):-int(h//2*2/90)],1.5).mean(0); a=2*np.pi*((np.arange(w)+.5)/w-(x+.5)/w)
B=np.stack([np.ones(w),np.cos(a),np.sin(a),np.cos(2*a),np.sin(2*a)],1)
print('horizon curve',np.round(np.linalg.lstsq(B,band,rcond=None)[0],3).tolist())
print('k',k)
