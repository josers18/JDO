"""When each word of the call is said, so the transcript shows a word only after the voice has said it.

Transcribes each dialogue clip with local whisper.cpp (word timestamps), lines the heard words up with the words the
transcript shows (call.json `text`; the voice may read `say`, e.g. numbers spelled out), and writes
<video-dir>/dialogue-words.json: {key: [ms the shown word has been said, ...]}. A shown word with no heard match
(like "$16.49", heard as "sixteen dollars and forty-nine cents") appears when that whole stretch has been said.
Usage: python3 -I wordtimes.py <video-dir>
"""
import difflib, json, os, re, subprocess, sys

MODEL = os.environ.get("WHISPER_MODEL", os.path.expanduser("~/Downloads/ggml-small.en.bin"))
HERE = os.path.dirname(os.path.abspath(__file__))
norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())


def heard(path):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-ar", "16000", "-ac", "1", "/tmp/wt.wav"], check=True)
    subprocess.run(["whisper-cli", "-m", MODEL, "-f", "/tmp/wt.wav", "-ml", "1", "-sow", "-oj", "-of", "/tmp/wt", "-np"], check=True, capture_output=True)
    out = []
    for s in json.load(open("/tmp/wt.json"))["transcription"]:
        for part in s["text"].split():
            if norm(part): out.append((norm(part), s["offsets"]["to"]))
    return out


def align(shown, words):
    a, b = [norm(w) for w in shown], [w for w, _ in words]
    ends = [None] * len(shown)
    blocks = difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    for blk in blocks:
        for k in range(blk.size): ends[blk.a + k] = words[blk.b + k][1]
    # Unmatched shown words wait for the heard stretch up to the next match.
    last = 0
    for i in range(len(ends)):
        if ends[i] is None:
            nxt = next((j for j in range(i + 1, len(ends)) if ends[j] is not None), None)
            # the heard word just before the next matched word marks the end of the stretch
            if nxt is not None:
                jb = next(blk.b for blk in blocks for k in range(blk.size) if blk.a + k == nxt) - 1
                ends[i] = words[jb][1] if jb >= 0 else last
            else:
                ends[i] = words[-1][1] if words else last
        ends[i] = max(ends[i], last)
        last = ends[i]
    return ends


def main():
    out = sys.argv[1]
    lines = {l["key"]: l for l in json.load(open(os.path.join(HERE, "call.json")))["lines"]}
    result = {}
    for c in json.load(open(os.path.join(out, "dialogue-clips.json"))):
        shown = lines[c["id"]]["text"].split()
        words = heard(c["file"])
        result[c["id"]] = {"text": lines[c["id"]]["text"], "at": align(shown, words)}
        print(f"  words {c['id']}: {len(shown)} shown, {len(words)} heard, last at {result[c['id']]['at'][-1]} ms of {c['ms']}")
    json.dump(result, open(os.path.join(out, "dialogue-words.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
