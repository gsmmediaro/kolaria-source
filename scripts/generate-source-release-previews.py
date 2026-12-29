from pathlib import Path
import os
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
public=root/'apps/web/public'
regular=os.environ.get('KOLARIA_PREVIEW_FONT',r'C:\Windows\Fonts\arial.ttf')
bold=os.environ.get('KOLARIA_PREVIEW_BOLD_FONT',r'C:\Windows\Fonts\arialbd.ttf')
def font(size,b=False):
 return ImageFont.truetype(bold if b else regular,size)
def card(size=(1200,630),subtitle='AI visibility software'):
 im=Image.new('RGB',size,'#0D252B');d=ImageDraw.Draw(im);w,h=size
 d.rounded_rectangle((64,64,w-64,h-64),radius=36,fill='#102F35',outline='#39737B',width=2)
 d.ellipse((102,104,158,160),fill='#24D4DF');d.text((184,106),'KOLARIA',font=font(36,True),fill='#E4F6F7')
 d.text((103,h//2-53),'Kolaria',font=font(86,True),fill='#F5FFFF');d.text((108,h//2+64),subtitle,font=font(28),fill='#9CC7CB');return im
for f in (public/'og').glob('*.png'):card().save(f,format='PNG')
card().save(public/'og-image.png',format='PNG')
for f in [public/'demo.webp',public/'demo-dark.webp']:card(subtitle='Product illustration').save(f,format='WEBP',quality=90)
Image.new('RGB',(1200,630),'#102F35').save(public/'marketing/chat-bg.jpg',quality=92)
Image.new('RGB',(1200,630),'#102F35').save(public/'blog/og-dither.png')
