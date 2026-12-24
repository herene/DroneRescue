import json
from pathlib import Path

from pptx import Presentation
from pptx.chart.data import ChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt
from lxml import etree


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "数据"
EVIDENCE = ROOT / "证据"
OUT = ROOT / "端侧YOLOv5s-RKNN-与PC-DSH-对比实验.pptx"
FONT = "Microsoft YaHei"

NAVY = RGBColor(11, 29, 42)
INK = RGBColor(28, 43, 56)
TEAL = RGBColor(0, 150, 145)
TEAL_DARK = RGBColor(0, 110, 108)
ORANGE = RGBColor(224, 145, 0)
MUTED = RGBColor(95, 112, 128)
LINE = RGBColor(218, 226, 234)
BG = RGBColor(247, 249, 252)
CARD = RGBColor(255, 255, 255)
PALE_TEAL = RGBColor(231, 246, 245)
PALE_ORANGE = RGBColor(255, 246, 228)
PALE_RED = RGBColor(253, 237, 235)
WHITE = RGBColor(255, 255, 255)
COVER_BG = RGBColor(9, 24, 37)
DARK_CARD = RGBColor(20, 42, 58)


def rgb_hex(color):
    return "%02X%02X%02X" % (color[0], color[1], color[2])


def set_run(run, size=16, color=INK, bold=False, font=FONT):
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    ea = rPr.find(qn("a:ea"))
    if ea is None:
        ea = etree.SubElement(rPr, qn("a:ea"))
    ea.set("typeface", font)


def add_text(slide, x, y, w, h, items, size=16, color=INK, bold=False,
             align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=1.05,
             margin=0):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = Inches(margin)
    tf.margin_right = Inches(margin)
    tf.margin_top = Inches(0)
    tf.margin_bottom = Inches(0)
    tf.vertical_anchor = anchor
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.space_before = Pt(0)
        p.space_after = Pt(0)
        p.line_spacing = spacing
        if isinstance(item, str):
            r = p.add_run()
            r.text = item
            set_run(r, size=size, color=color, bold=bold)
        else:
            for seg in item:
                r = p.add_run()
                r.text = seg.get("text", "")
                set_run(
                    r,
                    size=seg.get("size", size),
                    color=seg.get("color", color),
                    bold=seg.get("bold", bold),
                )
    return box


def add_rect(slide, x, y, w, h, fill=CARD, line=None, radius=True, line_w=1):
    shape_type = MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
    shp = slide.shapes.add_shape(shape_type, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(line_w)
    shp.shadow.inherit = False
    if radius:
        try:
            shp.adjustments[0] = 0.06
        except Exception:
            pass
    return shp


def add_arrow(slide, x, y, w=0.32, h=0.28, color=TEAL, left=False):
    shp = slide.shapes.add_shape(
        MSO_SHAPE.LEFT_ARROW if left else MSO_SHAPE.RIGHT_ARROW,
        Inches(x), Inches(y), Inches(w), Inches(h),
    )
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def add_header(slide, kicker, title, subtitle=None, title_size=27):
    add_text(slide, 0.55, 0.34, 9.8, 0.26, [kicker], size=10.5, color=TEAL, bold=True)
    add_text(slide, 0.55, 0.63, 12.2, 0.62, [title], size=title_size, color=NAVY, bold=True)
    add_rect(slide, 0.55, 1.30, 0.72, 0.055, fill=ORANGE, radius=False)
    if subtitle:
        add_text(slide, 0.55, 1.42, 12.2, 0.35, [subtitle], size=11.5, color=MUTED)


def add_footer(slide, number):
    add_rect(slide, 0.55, 7.12, 12.23, 0.012, fill=LINE, radius=False)
    add_text(slide, 0.55, 7.18, 8.0, 0.2,
             ["DroneRescue · V4 单机实验  |  山火场景三端侧模型 | YOLOv5s · GroundingDINO · Qwen3 · PC DSH"],
             size=8.5, color=MUTED)
    add_text(slide, 11.95, 7.18, 0.85, 0.2, [f"{number:02d}"], size=8.5, color=MUTED,
             align=PP_ALIGN.RIGHT)


def add_metric_card(slide, x, y, w, h, label, value, note, accent=TEAL, pale=PALE_TEAL,
                    value_size=29):
    add_rect(slide, x, y, w, h, fill=CARD, line=LINE)
    add_rect(slide, x, y, 0.065, h, fill=accent, radius=False)
    add_text(slide, x + 0.24, y + 0.20, w - 0.4, 0.24, [label], size=10.5, color=MUTED)
    add_text(slide, x + 0.24, y + 0.48, w - 0.4, 0.58, [value], size=value_size,
             color=NAVY, bold=True)
    if note:
        add_text(slide, x + 0.24, y + h - 0.44, w - 0.4, 0.32, [note], size=9.2, color=MUTED)


def add_pill(slide, x, y, w, text, fill=PALE_TEAL, color=TEAL_DARK, size=10.5, h=0.34):
    add_rect(slide, x, y, w, h, fill=fill, line=None)
    add_text(slide, x, y + 0.055, w, h - 0.1, [text], size=size, color=color, bold=True,
             align=PP_ALIGN.CENTER)


def add_bullet_list(slide, x, y, w, h, items, size=14, color=INK, bullet_color=TEAL,
                    spacing=1.14):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = Inches(0)
    tf.margin_right = Inches(0)
    tf.margin_top = Inches(0)
    tf.margin_bottom = Inches(0)
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_before = Pt(0)
        p.space_after = Pt(7)
        p.line_spacing = spacing
        r = p.add_run()
        r.text = "• "
        set_run(r, size=size, color=bullet_color, bold=True)
        if isinstance(item, str):
            r2 = p.add_run()
            r2.text = item
            set_run(r2, size=size, color=color)
        else:
            for seg in item:
                r2 = p.add_run()
                r2.text = seg.get("text", "")
                set_run(r2, size=seg.get("size", size), color=seg.get("color", color),
                        bold=seg.get("bold", False))
    return box


def set_cell(cell, text, size=11.5, color=INK, bold=False, fill=None, align=PP_ALIGN.LEFT):
    cell.text = ""
    tf = cell.text_frame
    tf.word_wrap = True
    tf.margin_left = Inches(0.12)
    tf.margin_right = Inches(0.10)
    tf.margin_top = Inches(0.06)
    tf.margin_bottom = Inches(0.06)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = align
    r = p.add_run()
    r.text = text
    set_run(r, size=size, color=color, bold=bold)
    if fill is not None:
        cell.fill.solid()
        cell.fill.fore_color.rgb = fill


def add_table(slide, x, y, w, h, rows, col_widths, header_fill=NAVY, header_color=WHITE,
              body_size=11.5, header_size=11.5, row_heights=None, first_col_bold=False):
    shape = slide.shapes.add_table(len(rows), len(rows[0]), Inches(x), Inches(y),
                                   Inches(w), Inches(h))
    table = shape.table
    table.first_row = True
    table.horz_banding = False
    for i, cw in enumerate(col_widths):
        table.columns[i].width = Inches(cw)
    if row_heights:
        for i, rh in enumerate(row_heights):
            table.rows[i].height = Inches(rh)
    for ri, row in enumerate(rows):
        for ci, val in enumerate(row):
            cell = table.cell(ri, ci)
            if ri == 0:
                set_cell(cell, val, size=header_size, color=header_color, bold=True,
                         fill=header_fill, align=PP_ALIGN.CENTER if ci > 0 else PP_ALIGN.LEFT)
            else:
                set_cell(cell, val, size=body_size,
                         color=INK,
                         bold=(first_col_bold and ci == 0),
                         fill=CARD if ri % 2 == 1 else RGBColor(246, 249, 252),
                         align=PP_ALIGN.CENTER if ci > 0 else PP_ALIGN.LEFT)
    return table


def style_chart(chart):
    chart.has_legend = False
    chart.has_title = False
    chart.font.name = FONT
    chart.font.size = Pt(11)
    chart.font.color.rgb = MUTED
    try:
        chart.chart_style = 2
    except Exception:
        pass


def add_notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text

