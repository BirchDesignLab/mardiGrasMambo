"""Cuts one font file down to what the page sets, for the offline core. Run by scripts/fetch-fonts.mjs.

    python scripts/cut-font.py <in> <out.woff2> <unicodes>

Keeps the characters asked for and drops hinting. Kerning is kept only where it can be seen: pairs of plain
letters and digits moved by at least 2.5 percent of the letter size. The full kerning table was larger than
the letters themselves. Cutting a file that is already cut gives the same file, so this also runs with no download.
Needs fonttools and brotli.
"""
import sys

from fontTools import subset
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

LEAST = 0.025


def pairs(font):
    """Every kerning pair of the font as {(left, right): units}, the first rule that names a pair winning."""
    found = {}
    if "GPOS" not in font:
        return found
    names = font.getGlyphOrder()
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for table in lookup.SubTable:
            table = table.ExtSubTable if table.LookupType == 9 else table
            if table.LookupType != 2:
                continue
            for i, left in enumerate(table.Coverage.glyphs):
                if table.Format == 1:
                    values = {r.SecondGlyph: r.Value1 for r in table.PairSet[i].PairValueRecord}
                else:
                    row = table.Class1Record[table.ClassDef1.classDefs.get(left, 0)].Class2Record
                    values = {right: row[table.ClassDef2.classDefs.get(right, 0)].Value1 for right in names}
                for right, value in values.items():
                    found.setdefault((left, right), getattr(value, "XAdvance", 0) or 0)
    return found


def main(source, out, unicodes):
    options = subset.Options()
    options.flavor = "woff2"
    options.hinting = False
    options.layout_features = ["kern"]
    options.drop_tables += ["STAT", "gasp"]
    font = subset.load_font(source, options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=subset.parse_unicodes(unicodes))
    subsetter.subset(font)
    plain = {glyph for code, glyph in font.getBestCmap().items() if code < 128 and chr(code).isalnum()}
    least = font["head"].unitsPerEm * LEAST
    kept = {p: v for p, v in pairs(font).items() if p[0] in plain and p[1] in plain and abs(v) >= least}
    for tag in ("GPOS", "GDEF", "GSUB"):
        if tag in font:
            del font[tag]
    rules = "".join(f"pos {a} {b} {v};" for (a, b), v in sorted(kept.items()))
    addOpenTypeFeaturesFromString(font, "feature kern {" + rules + "} kern;", tables=["GPOS"])
    subset.save_font(font, out, options)


if __name__ == "__main__":
    main(*sys.argv[1:4])
