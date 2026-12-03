from pathlib import Path
import re
from xml.sax.saxutils import escape
from PIL import Image as PILImage, ImageDraw, ImageFont
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether
from reportlab.lib.pagesizes import A4

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'output/pdf'
SOURCE=ROOT/'docs/SYSTEM_DATA_FLOW_REPORT.md'
REG='/Users/sungwoncho/Library/Fonts/NanumSquareRoundR.ttf'
BOLD='/Users/sungwoncho/Library/Fonts/NanumSquareRoundB.ttf'
pdfmetrics.registerFont(TTFont('Korean', REG))
pdfmetrics.registerFont(TTFont('KoreanBold', BOLD))

def draw_diagram(path, boxes, arrows, width, height):
    im=PILImage.new('RGB',(width,height),'#f7f6fc'); draw=ImageDraw.Draw(im)
    font=ImageFont.truetype(BOLD,31); small=ImageFont.truetype(REG,24)
    for start,end,dashed in arrows:
        x1,y1=start; x2,y2=end
        if dashed:
            import math
            length=math.hypot(x2-x1,y2-y1)
            for i in range(0,int(length),20):
                a=i/length; b=min(i+10,length)/length
                draw.line((x1+(x2-x1)*a,y1+(y2-y1)*a,x1+(x2-x1)*b,y1+(y2-y1)*b),fill='#aaa2c5',width=4)
        else: draw.line((x1,y1,x2,y2),fill='#aaa2c5',width=4)
        import math
        angle=math.atan2(y2-y1,x2-x1); n=14
        draw.polygon([(x2,y2),(x2-n*math.cos(angle-.45),y2-n*math.sin(angle-.45)),(x2-n*math.cos(angle+.45),y2-n*math.sin(angle+.45))],fill='#aaa2c5')
    for x,y,w,h,title,subtitle,kind in boxes:
        fill={'main':'#ffffff','accent':'#eae2ff','future':'#f2eff8','dark':'#29203f'}[kind]
        draw.rounded_rectangle((x,y,x+w,y+h),radius=20,fill=fill,outline='#cfc8df',width=2)
        color='#ffffff' if kind=='dark' else '#29203f'
        draw.text((x+w/2,y+19),title,font=font,fill=color,anchor='ma')
        if subtitle: draw.text((x+w/2,y+65),subtitle,font=small,fill='#6d627f' if kind!='dark' else '#d9d2e5',anchor='ma')
    im.save(path)

diagram1=OUT/'system_data_flow.png'
boxes=[(60,60,320,110,'음악 파일','원본 곡','accent'),(455,60,350,110,'음원 분리 · 음악 분석','박자 · 레이어 · 분위기 후보','main'),(880,60,360,110,'모바일 앱 · 워치','재생 · 믹서 · 연습 이벤트','accent'),(60,300,320,110,'웹캠 영상','관절 추정 · 촬영','accent'),(455,300,350,110,'움직임 분석','부위 · 공간 · 4카운트 특징','main'),(880,300,360,110,'촬영 영상 저장','원곡 시간축 합성','main'),(60,550,320,110,'개입 시점 판정','Inspector에서 후보 확인','main'),(455,550,350,110,'프로젝트 타임라인','겹치는 부분만 최신 영상으로','accent'),(880,550,360,110,'웹 디스플레이','타임라인 기준 움직임 시각화','dark'),(455,800,350,110,'영상 간 동작 비교','추가 개발 필요','future'),(880,800,360,110,'AI 제안 · 캐릭터','검증 후 자동 표시','future')]
arrows=[((380,115),(455,115),False),((805,115),(880,115),False),((1060,170),(1060,300),False),((380,355),(455,355),False),((805,355),(880,355),False),((630,410),(630,550),False),((1060,410),(1060,480),False),((1060,480),(630,480),False),((630,480),(630,550),False),((805,605),(880,605),False),((455,605),(380,605),False),((630,660),(630,800),True),((805,855),(880,855),True)]
draw_diagram(diagram1,boxes,arrows,1300,970)
diagram2=OUT/'intervention_flow.png'
boxes2=[(420,30,360,100,'연습 상태 관찰','촬영 · 움직임 · 경과 시간','accent'),(420,200,360,100,'촬영 중 여부 확인','촬영 중에는 개입 후보 보류','main'),(40,400,250,115,'같은 구간 촬영','3회 이상','main'),(320,400,250,115,'촬영 후 경과','30초 · 테스트용','main'),(600,400,250,115,'움직임 부족','추적 가능 시 30초','main'),(880,400,280,115,'유사 동작 반복','영상 간 비교 · 개발 필요','future'),(420,600,360,110,'Analysis Inspector','후보 시점과 근거 확인','dark'),(420,790,360,110,'제안 · 캐릭터 표시','후보 검증 후 연결','future')]
arrows2=[((600,130),(600,200),False),((600,300),(600,350),False),((165,350),(1020,350),False),((165,350),(165,400),False),((445,350),(445,400),False),((725,350),(725,400),False),((1020,350),(1020,400),True),((165,515),(165,560),False),((165,560),(600,560),False),((445,515),(445,560),False),((725,515),(725,560),False),((1020,515),(1020,560),True),((1020,560),(600,560),True),((600,560),(600,600),False),((600,710),(600,790),True)]
draw_diagram(diagram2,boxes2,arrows2,1200,955)

styles={
 'title':ParagraphStyle('title',fontName='KoreanBold',fontSize=22,leading=30,textColor=colors.HexColor('#251b39'),spaceAfter=12),
 'h1':ParagraphStyle('h1',fontName='KoreanBold',fontSize=15,leading=22,textColor=colors.HexColor('#312044'),spaceBefore=15,spaceAfter=7,keepWithNext=True),
 'h2':ParagraphStyle('h2',fontName='KoreanBold',fontSize=11.5,leading=17,textColor=colors.HexColor('#523b6e'),spaceBefore=11,spaceAfter=5,keepWithNext=True),
 'body':ParagraphStyle('body',fontName='Korean',fontSize=9.3,leading=15.5,textColor=colors.HexColor('#282437'),spaceAfter=7,wordWrap='CJK'),
 'bullet':ParagraphStyle('bullet',fontName='Korean',fontSize=9.2,leading=15,textColor=colors.HexColor('#282437'),leftIndent=12,firstLineIndent=-9,spaceAfter=4,wordWrap='CJK'),
 'cell':ParagraphStyle('cell',fontName='Korean',fontSize=8.4,leading=13,textColor=colors.HexColor('#282437'),wordWrap='CJK'),
 'head':ParagraphStyle('head',fontName='KoreanBold',fontSize=8.5,leading=13,textColor=colors.white,wordWrap='CJK'),
 'note':ParagraphStyle('note',fontName='Korean',fontSize=8,leading=12,textColor=colors.HexColor('#6c617b'),alignment=TA_CENTER,spaceAfter=9),
}
def para(s,style='body'):
    s=escape(s)
    s=re.sub(r'\*\*(.+?)\*\*',r'<font name="KoreanBold">\1</font>',s)
    s=re.sub(r'`([^`]+)`',r'\1',s)
    return Paragraph(s,styles[style])

def table(rows,widths=None):
    data=[[para(c,'head' if i==0 else 'cell') for c in row] for i,row in enumerate(rows)]
    t=Table(data,colWidths=widths or [95,225,170],repeatRows=1,hAlign='LEFT')
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#504267')),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f7f5fa')]),('GRID',(0,0),(-1,-1),.35,colors.HexColor('#ddd7e5')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
    return t

tables={
'### 3.1 신체 부위 사용과 사용 편향':[['항목','데이터 / 의미','현황 및 한계'],['부위 사용','좌·우 팔, 다리, 몸통의 상대적 움직임','구현·검증 중; 근육 사용량은 아님'],['상·하체 비율','양팔 대 양다리, 또는 양팔+몸통 대 양다리','표현별 정의가 다름'],['사용 편향','상·하체 60% 초과 지속시간과 이전 관찰','단기 관찰; 장기 성향 검증 필요']],
'### 3.2 동작 종류와 연결':[['항목','분석 내용','현황 및 한계'],['팔다리','hold, reach, circle, swing, shake, step','관절 경로의 규칙 기반 후보'],['몸통','hold, shift, travel, jump, drop','실제 동작 의미 판별은 아님'],['연결','라벨 시작·종료, 지속시간, 전환 간격','휴리스틱; 안무 연결 품질 검증 필요']],
'### 3.3 움직임의 크기, 속도와 질감':[['항목','분석 내용','현황 및 한계'],['크기 · 방향','small / medium / large; 좌우·상하','정규화된 영상 기반 추정'],['속도 · 질감','still / slow / medium / fast; smooth / sharp','관찰 창의 속도 변화 기반'],['변화 추세','분포, 속도 변화율, 가속·감속 후보','관성 센서의 물리 가속도가 아님']],
'### 3.4 공간 사용':[['항목','분석 내용','현황 및 한계'],['공간 · 높이','좌·중앙·우, low / mid / high, 위치와 폭','카메라 영상에서 추정'],['깊이 · 체중','near / home / far, 좌우 위치 후보','실제 깊이·압력 측정 아님'],['발 히트맵','8 × 8 격자, 최대 셀 기준 정규화','가려진 발 제외; 바닥 거리 보정 별도']],
'### 3.5 반복 동작과 다양성':[['항목','현재 상태','남은 작업'],['4카운트 특징','관측 가능한 팔·다리 궤적 저장','실제 촬영으로 정확도 확인'],['유사도','촬영 내 후보, 시험 임계값 50%','확률·검증된 정확도가 아님'],['영상 간 비교','현재 미구현','타임라인의 남은 구간 기준으로 연결']],
'### 5.1 곡의 구조와 레이어':[['항목','데이터','현황 및 한계'],['박자 · 구조','tempo, beats, eights, sections, phrases','원곡 시간축의 추정 구조'],['강세 · 레이어','accents, stemEvents','강세와 악기 등장·퇴장 후보'],['음향 신호','envelope, 레이어별 에너지','10 Hz 표본; 구간별 신호 관찰']],
'### 5.2 음색, 화성과 분위기':[['항목','분석 내용','현황 및 한계'],['음향 특징','RMS, 스펙트럼 중심·평탄도, MFCC','곡 전체와 section별 요약'],['화성 특징','chroma와 음높이 계열 변화량','감정적 긴장감의 확정값 아님'],['분위기','CLAP 오디오·텍스트 유사도','감정 확률이 아닌 후보; 품질 검증 필요']],
'## 6. 움직임과 음악의 결합':[['항목','현재 가능한 분석','해석 범위'],['시간 정렬','원곡 위치, 배속, 반복, 4카운트 전달','기기 간 지연을 포함한 근사값'],['구간별 움직임','section별 속도와 부위별 평균','구간 변화의 해석은 추가 검증'],['부위 × 레이어','움직임 속도와 레이어 신호의 상관','악기를 따라 춤췄다는 인과 증거 아님']],
'### 8.1 개입 시점':[['후보 조건','시험 기준','상태'],['같은 구간 반복 촬영','3회 이상; 구간 80% 이상 겹침','Inspector 판정'],['마지막 촬영 후 대기','30초; 실제 기준은 추후 검토','Inspector 판정'],['움직임 부족','추적 가능한 상태로 30초','Inspector 판정; 의도는 구분 불가'],['다른 영상의 유사 동작','떨어진 4카운트, 50% 이상, 3회','미구현; 집계 기준 결정 필요']],
}

def footer(canvas,doc):
    canvas.setFont('Korean',8); canvas.setFillColor(colors.HexColor('#877e91'))
    canvas.drawString(52,30,'Eight 8 · 데이터 흐름과 분석 현황 · 2026.11.30')
    canvas.drawRightString(A4[0]-52,30,str(doc.page))

story=[]; lines=SOURCE.read_text().splitlines(); i=0; first=True
while i<len(lines):
    line=lines[i].strip(); i+=1
    if not line: continue
    if line.startswith('```mermaid'):
        while i<len(lines) and not lines[i].startswith('```'): i+=1
        i+=1
        story.extend([Image(str(diagram1),width=490,height=490*970/1300),para('실선: 현재 주요 흐름  ·  점선: 추가 개발 또는 검증 후 연결','note')])
        continue
    if line.startswith('# '):
        story.append(para(line[2:],'title')); continue
    if line.startswith('## ') or line.startswith('### '):
        style='h2' if line.startswith('### ') else 'h1'
        story.append(para(line.lstrip('# '),style))
        if line in tables:
            story.append(table(tables[line])); story.append(Spacer(1,7))
        if line=='### 8.1 개입 시점':
            story.extend([Image(str(diagram2),width=465,height=465*955/1200),para('점선: 아직 연결되지 않은 기능','note')])
        continue
    if line.startswith('- '): story.append(para('•  '+line[2:],'bullet')); continue
    if line.startswith('> '): story.append(para('“'+line[2:]+'”')); continue
    story.append(para(line))

doc=SimpleDocTemplate(str(OUT/'Eight8_시스템_분석_보고서.pdf'),pagesize=A4,rightMargin=52,leftMargin=52,topMargin=48,bottomMargin=54,title='Eight 8 시스템 데이터 흐름과 분석 현황',author='Eight 8')
doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(OUT/'Eight8_시스템_분석_보고서.pdf')
