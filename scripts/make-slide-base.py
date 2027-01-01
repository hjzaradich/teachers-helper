# Makes the empty PowerPoint file that the app fills with slides. Needs python-pptx, so run it in a cloud session:
#   python3 scripts/make-slide-base.py OUT.pptx
import sys
from pptx import Presentation
from pptx.util import Inches
p=Presentation(); old=p.slide_width; p.slide_width=Inches(13.333); f=p.slide_width/old
for holder in [p.slide_master,*p.slide_layouts]:
    for s in holder.placeholders:
        if s._element.spPr.xfrm is not None: s.left,s.width=int(s.left*f),int(s.width*f)
s=p.slides.add_slide(p.slide_layouts[0]); s.notes_slide
i=p.slides._sldIdLst[0]; p.part.drop_rel(i.rId); p.slides._sldIdLst.remove(i)
p.core_properties.author=''; p.core_properties.last_modified_by=''
p.save(sys.argv[1])
