import sys,zlib,struct,pathlib
out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def png(n):
 rows=[]
 for y in range(n):
  row=bytearray()
  for x in range(n):
   X,Y=x/n,y/n
   bg=(23,104,121,255)
   if .18<X<.78 and .17<Y<.72:
    bg=(249,252,253,255)
   if .35<X<.65 and .33<Y<.37 or .35<X<.65 and .47<Y<.51 or .35<X<.55 and .59<Y<.63:
    bg=(23,104,121,255)
   if .63<X<.83 and .61<Y<.83 and Y<1.43-X*.8:
    bg=(249,252,253,255)
   row.extend(bg)
  rows.append(b'\x00'+row)
 def chunk(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',n,n,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b'')
for n in (16,32):(out/f'gpt{n}.png').write_bytes(png(n))
