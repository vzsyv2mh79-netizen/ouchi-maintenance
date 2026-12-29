#!/usr/bin/env python3
"""Render the Japanese listing draft offline, excluding account and owner fields."""
from html import escape
import json
from pathlib import Path
import runpy

validator = runpy.run_path(str(Path(__file__).with_name('verify-listing-draft.py')))
source = validator['DEFAULT_LISTING']
destination = source.with_name('APP_STORE_LISTING_PREVIEW.html')


def render(draft):
    errors, counts = validator['check_fields'](draft)
    if errors or counts != draft['fieldValidation']:
        raise ValueError(errors or 'Update fieldValidation after changing copy')
    fields = {k: escape(v) for k, v in draft['fields'].items()}
    labels = {k: escape(v) for k, v in draft['previewLabels'].items()}
    gates = ''.join(f'<li>{escape(gate)}</li>' for gate in draft['releaseGates'])
    return f"""<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{labels['title']}</title>
<style>
:root {{color-scheme:light dark;--bg:#f4f6f5;--paper:white;--ink:#162923;--accent:#116854;--line:#d9e3df}}
@media(prefers-color-scheme:dark){{:root{{--bg:#101715;--paper:#1a2522;--ink:#f1f7f4;--accent:#8ddbc7;--line:#34463f}}}}
body{{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.8 system-ui,sans-serif;overflow-wrap:anywhere}}
main{{max-width:43rem;margin:auto;padding:clamp(1rem,4vw,2.5rem)}}
header{{padding:1.3rem .25rem}} h1{{margin:.4rem 0 0;font-size:2rem;letter-spacing:.025em}}
h2,summary{{font-size:1.1rem;font-weight:650;margin:0;color:var(--accent)}}
small{{font-size:.88rem;font-weight:600;color:var(--accent)}}
section,details{{border:1px solid var(--line);border-radius:1rem;background:var(--paper);margin-bottom:1rem;padding:clamp(1rem,4vw,1.6rem)}}
summary{{cursor:pointer;min-height:2.75rem;line-height:2.5}}
p{{white-space:pre-wrap;margin:.65rem 0 0}}ol{{padding-left:1.45em;margin-bottom:0}}li+li{{margin-top:.65em}}
</style>
<main>
<header>
<small>日本版 {escape(draft['version'])}　/　{labels['badge']}</small>
<h1>{fields['name']}</h1>
{fields['subtitle']}
</header>
<section>
<h2>{labels['promo']}</h2>
<p>{fields['promotionalText']}</p>
</section>
<section>
<h2>{labels['description']}</h2>
<p>{fields['description']}</p>
</section>
<section>
<h2>検索キーワード</h2>
<p>{fields['keywords']}</p>
<small>{counts['keywords']['utf8Bytes']} / 100 バイト</small>
</section>
<details>
<summary>審査メモ（掲載文には含めない）</summary>
<small>{counts['reviewNotes']['utf8Bytes']} / 4,000 バイト</small>
<p>{escape(draft['reviewNotes'])}</p>
</details>
<section>
<h2>{labels['gates']}</h2>
<p>{labels['note']}</p>
<ol>{gates}</ol>
</section>
</main>
</html>
"""


if __name__ == '__main__':
    destination.write_text(render(json.loads(source.read_text(encoding='utf-8'))), encoding='utf-8')
