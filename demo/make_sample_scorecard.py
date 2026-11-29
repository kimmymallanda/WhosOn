"""Draws a made-up, filled-in scorecard image for testing the scorecard reader. Needs pillow."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

LINES = [("Ava Chen", "Brooke Patel", "6-3", "6-4"), ("Carla Ruiz", "Lena Fischer", "4-6", "3-6"),
         ("Ellie Brooks", "Fran Okafor", "6-2", "6-7", "1-0"), ("Maya Singh", "Priya Shah", "2-6", "4-6"),
         ("Hana Sato", "Sam Torres", "7-5", "6-3")]


def font(size):
    return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", size)


img = Image.new("RGB", (1200, 950), "white")
d = ImageDraw.Draw(img)
d.text((40, 30), "ALTA Scorecard (SAMPLE, made up)   2026 Fall Sunday Women AA-3", font=font(30), fill="black")
d.text((40, 80), "Date played: 11/29/2026", font=font(28), fill="black")
d.text((40, 130), "HOME", font=font(28), fill="black")
d.text((520, 130), "sets (home - away)", font=font(24), fill="black")
d.text((830, 130), "AWAY (Sample Team 6)", font=font(28), fill="black")
for i, (a, b, *sets) in enumerate(LINES):
    y = 190 + i * 140
    d.line((40, y - 12, 1160, y - 12), fill="gray", width=2)
    d.text((40, y + 20), f"{i + 1}D", font=font(30), fill="black")
    d.text((110, y), a, font=font(28), fill="black")
    d.text((110, y + 50), b, font=font(28), fill="black")
    d.text((520, y + 25), "   ".join(sets), font=font(32), fill="black")
    d.text((830, y), f"Opponent {2 * i + 1}", font=font(28), fill="black")
    d.text((830, y + 50), f"Opponent {2 * i + 2}", font=font(28), fill="black")
out = Path(__file__).resolve().parent / "sample-scorecard.png"
img.save(out)
print(out)
