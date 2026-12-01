# Samuel Landis | November 30 2026
# Builds keeper-of-the-sun.html: finalProject.html with every script pasted inline so the game is one file
# Run it again after changing a .js file: python3 build_artifact.py
import re

html = open("finalProject.html").read()

def inline(match):
    code = open(match.group(1)).read().replace("</script", "<\\/script")
    return "<script>\n" + code + "\n</script>"

html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
open("keeper-of-the-sun.html", "w").write(html)
print("wrote keeper-of-the-sun.html,", len(html) // 1024, "KB")
