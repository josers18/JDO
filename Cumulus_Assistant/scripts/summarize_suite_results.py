#!/usr/bin/env python3
"""Summarize Testing Center results for the Cumulus_Assistant_Knowledge_Search suite.

Testing Center counts an output_validation score of 3 or 4 (out of 5) as PASS, so a pass can hide an
answer that left out part of the expected outcome. This prints each case's assertions and score, and
flags every output_validation score below 5 with the judge's explanation.

Usage (each file is the JSON from `sf agent test run --json --result-format json` or
`sf agent test results --json --result-format json`):
    python3 -I scripts/summarize_suite_results.py run1.json [run2.json ...]
"""
import json
import sys


def load(path):
    text = open(path).read()
    # sf CLI may print warnings before the JSON.
    return json.loads(text[text.index('{'):])['result']


def main(paths):
    flagged = 0
    for path in paths:
        result = load(path)
        print(f"== {result.get('runId', path)} {result.get('status', '')}")
        for case in result.get('testCases', []):
            checks = {r['name']: r for r in case.get('testResults', [])}
            output = checks.get('output_validation', {})
            score = output.get('score')
            others = ' '.join(f"{name}={r['result']}" for name, r in checks.items() if name != 'output_validation')
            mark = '  <-- score below 5' if score is not None and score < 5 else ''
            print(f"  {case.get('testNumber')} {case['inputs']['utterance'][:50]:<50} "
                  f"output={output.get('result')} score={score} {others}{mark}")
            if mark:
                flagged += 1
                print(f"      judge: {output.get('metricExplainability', '')}")
    print(f"{flagged} output_validation score(s) below 5")


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
