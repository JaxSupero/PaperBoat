"""Freeze the shipped typography baseline for the custom-font batch."""
import hashlib
import json
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
assert not out.exists() or set(item.name for item in out.iterdir()) == {'freeze-baseline.py'}, f'refusing to replace existing batch evidence: {out}'
source_receipt = json.loads((root / 'tests/reading-style-20261215/confirmed-delivery/host-runs.json').read_text(encoding='utf-8'))
source_hashes = source_receipt['sourceHashesAfter']
assert source_receipt['sourcesUnchanged'] is True
before = out / 'before'
before.mkdir(parents=True, exist_ok=True)
for relative, expected in source_hashes.items():
    source = root / relative
    data = source.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    assert digest == expected, f'shipped source changed: {relative}'
    destination = before / relative
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open('xb') as handle:
        handle.write(data)
prior = json.loads((root / 'tests/reading-style-20261215/final-verification.json').read_text(encoding='utf-8'))
hap = root / prior['artifact']
assert hashlib.sha256(hap.read_bytes()).hexdigest() == prior['hapSha256']
record = {
    'batch': 'custom-fonts-20261215',
    'baselineBatch': 'reading-style-20261215',
    'baselineArtifact': prior['artifact'],
    'baselineHapBytes': hap.stat().st_size,
    'baselineHapSha256': prior['hapSha256'],
    'databaseVersion': prior['databaseVersion'],
    'sourceFileCount': len(source_hashes),
    'sourceHashes': source_hashes,
    'filesCopied': len(source_hashes),
}
manifest = out / 'before/source-hashes.json'
manifest.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: record[key] for key in ('baselineArtifact', 'baselineHapBytes', 'baselineHapSha256', 'databaseVersion', 'sourceFileCount')}, ensure_ascii=False))
