"""Freeze and cross-verify the final custom-font regression/build evidence.

This script is intentionally not run by its authoring agent. The parent agent
reviews and runs it after the release regression and build receipts settle.
"""
import argparse
import difflib
import hashlib
import json
import os
import re
import zipfile
from pathlib import Path


OUT = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / 'tests/engine-output'
UPSTREAM = ROOT / 'tests/reading-style-20261215/upstream'
EXPECTED_UPSTREAM = 'ba108a33dc54b276f1e1689ca7a92260d6d4b394'
EXPECTED_ARIAL_SHA256 = 'c9b76220a5be42ead4733611e417cd65c5fd8aeaa33eb56576ac378a37d130a1'
EXPECTED_ARIAL_BYTES = 1036584
EXPECTED_BROWSER_PASSES = 76
EXPECTED_BUILD_INPUTS = 80
EXPECTED_BUILD_TASKS = 34
EXPECTED_READER_ASSETS = 21
MIN_HOST_TESTS = 421


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def sha_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha(path):
    return sha_bytes(path.read_bytes())


def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def text_bytes(data):
    if data.startswith(b'\xff\xfe'):
        return data.decode('utf-16')
    return data.decode('utf-8-sig')


def inside_root(path):
    try:
        path.relative_to(ROOT)
        return True
    except ValueError:
        return False


def project_path(raw, preferred_dir):
    candidate = Path(raw)
    if not candidate.is_absolute():
        if candidate.parts and candidate.parts[0] in {'tests', 'deliverables', 'entry', 'AppScope', 'tools'}:
            candidate = ROOT / candidate
        else:
            candidate = preferred_dir / candidate
    candidate = candidate.resolve()
    require(inside_root(candidate), f'Path must stay inside this project: {candidate}')
    return candidate


def safe_relative(raw):
    rel = Path(raw)
    require(not rel.is_absolute() and '..' not in rel.parts, f'Unsafe evidence path: {raw}')
    candidate = (ROOT / rel).resolve()
    require(inside_root(candidate), f'Evidence path escapes project: {raw}')
    return candidate


def checked_source(raw):
    unresolved = ROOT / Path(raw)
    require(not unresolved.is_symlink(), f'Refusing symlinked evidence input: {raw}')
    path = safe_relative(raw)
    require(path.is_file(), f'Missing source/input file: {raw}')
    return path


def save_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        require(path.is_file() and path.read_bytes() == data,
                f'Refusing to replace existing evidence with different bytes: {path}')
        return
    with path.open('xb') as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())


def plan_save(planned, path, data):
    path = Path(path)
    require(path not in planned, f'Duplicate archive destination: {path}')
    if path.exists():
        require(path.is_file() and path.read_bytes() == data,
                f'Refusing to replace existing evidence with different bytes: {path}')
    planned[path] = data


def archive_commit(planned):
    # Preflight every destination before writing any archive member.
    for path, data in planned.items():
        if path.exists():
            require(path.is_file() and path.read_bytes() == data,
                    f'Refusing to replace existing evidence with different bytes: {path}')
    for path, data in planned.items():
        save_bytes(path, data)


def resolve_regression_dir(raw):
    path = project_path(raw, OUT)
    require(path.is_dir(), f'Final regression directory does not exist: {path}')
    require((path / 'host-runs.json').is_file(), f'Missing host-runs.json in {path}')
    return path


def resolve_build_log(raw):
    candidate = Path(raw)
    if candidate.is_absolute():
        path = candidate.resolve()
        require(inside_root(path), f'Build log must stay inside this project: {path}')
        return path
    if candidate.parts and candidate.parts[0] in {'tests', 'deliverables'}:
        return project_path(candidate, ROOT)
    candidates = [(ROOT / candidate).resolve(), (ROOT / 'deliverables' / candidate).resolve()]
    for path in candidates:
        if path.is_file():
            require(inside_root(path), f'Build log must stay inside this project: {path}')
            return path
    return candidates[0]


def scope_for(name):
    if name.startswith('AppScope/') or name.startswith('entry/src/'):
        return 'source'
    if name.startswith('tests/') or name == 'tools/run-regression.mjs':
        return 'test'
    return 'other'


def unified_review(names, before_hashes, current_hashes):
    chunks = []
    for name in sorted(names):
        old = before_hashes.get(name)
        new = current_hashes.get(name)
        if old == new:
            continue
        left = (OUT / 'before' / name).read_text(encoding='utf-8-sig').splitlines(True) if old else []
        right = checked_source(name).read_text(encoding='utf-8-sig').splitlines(True) if new else []
        chunks.extend(difflib.unified_diff(left, right, fromfile='a/' + name, tofile='b/' + name))
    return ''.join(chunks).encode('utf-8')


def main():
    parser = argparse.ArgumentParser(description='Freeze final custom-font release evidence (not a build/test runner).')
    parser.add_argument('regression_dir', nargs='?',
                        default=os.environ.get('PAPERBOAT_FONT_REGRESSION_DIR', 'confirmed-release'),
                        help='final regression receipt directory; default: this batch/confirmed-release')
    parser.add_argument('build_log', nargs='?',
                        default=os.environ.get('PAPERBOAT_FONT_BUILD_LOG',
                                               'deliverables/build-font-custom-20261215-release.log'),
                        help='successful release build log; default: deliverables/*-release.log')
    args = parser.parse_args()

    regression_dir = resolve_regression_dir(args.regression_dir)
    regression_receipt_path = regression_dir / 'host-runs.json'
    regression = load(regression_receipt_path)
    before_hashes = load(OUT / 'before/source-hashes.json')['sourceHashes']
    current_hashes = regression['sourceHashesAfter']

    require(regression.get('sourcesUnchanged') is True, 'Final regression did not attest sourcesUnchanged=true')
    require(regression.get('sourceHashesBefore') == current_hashes,
            'Regression before/after source hash maps differ')
    require(isinstance(current_hashes, dict) and current_hashes,
            'Regression sourceHashesAfter must be a nonempty path/hash map')
    for name, digest in before_hashes.items():
        require(sha(OUT / 'before' / name) == digest, f'Frozen baseline source changed: {name}')
    require(len(before_hashes) == load(OUT / 'before/source-hashes.json')['sourceFileCount'],
            'Baseline source file count does not match its manifest')

    run_by_name = {run['name']: run for run in regression['runs']}
    require(len(run_by_name) == len(regression['runs']), 'Regression run names are duplicated')
    require(set(run_by_name) == {'host', 'statistics', 'commands', 'zip'},
            f'Unexpected final regression run set: {sorted(run_by_name)}')
    host = run_by_name['host']
    statistics = run_by_name['statistics']
    require(host.get('tests') == host.get('passed') and host['tests'] >= MIN_HOST_TESTS,
            f'Host regression must pass at least {MIN_HOST_TESTS} tests: {host}')
    require(statistics.get('tests') == 75 and statistics.get('passed') == 75,
            f'Statistics regression must pass 75/75: {statistics}')
    for name, run in run_by_name.items():
        require(run.get('exitCode') == 0 and run.get('signal') is None,
                f'Regression run failed: {name}')
        log_path = regression_dir / run['log']
        require(log_path.is_file() and sha(log_path) == run['logSha256'],
                f'Regression log hash mismatch: {run["log"]}')

    for name, digest in current_hashes.items():
        require(isinstance(name, str) and isinstance(digest, str), 'Invalid regression source hash entry')
        source = checked_source(name)
        require(sha(source) == digest, f'Final regression source changed after its receipt: {name}')

    build = load(ENGINE / 'build-workspace.json')
    verification = load(ENGINE / 'hap-verification.json')
    source_manifest = load(ENGINE / 'source-manifest.json')
    build_inputs = build['inputs']
    require(len(build_inputs) == EXPECTED_BUILD_INPUTS == verification['verifiedBuildInputs'],
            f'Expected {EXPECTED_BUILD_INPUTS} cross-verified build inputs')
    input_hashes = {}
    for item in build_inputs:
        name = item['path']
        require(name not in input_hashes, f'Duplicate build input: {name}')
        input_hashes[name] = item['sha256']
        require(sha(checked_source(name)) == item['sha256'], f'Build input no longer matches receipt: {name}')

    regression_runtime = {name: digest for name, digest in current_hashes.items()
                          if name.startswith('AppScope/') or name.startswith('entry/src/')}
    build_runtime = {name: digest for name, digest in input_hashes.items()
                     if name.startswith('AppScope/') or name.startswith('entry/src/')}
    manifest_runtime = {item['path']: item['sha256'] for item in source_manifest['files']}
    # The regression runner snapshots entry/src; AppScope is additionally
    # captured by the build and HAP source manifest, so compare those scopes explicitly.
    build_regression_runtime = {name: digest for name, digest in build_runtime.items()
                                if name.startswith('entry/src/')}
    require(regression_runtime == build_regression_runtime,
            'Runtime source hashes captured by regression do not exactly match entry/src build inputs')
    require(build_runtime == manifest_runtime,
            'Build runtime hashes do not match the complete AppScope/entry source manifest')
    for name, digest in regression_runtime.items():
        require(input_hashes[name] == digest, f'Build/regression source intersection differs: {name}')
    require(source_manifest['hapSha256'] == build['hapSha256'] == verification['sha256'],
            'Build, HAP verification and source manifest disagree on HAP SHA-256')

    build_log_path = resolve_build_log(args.build_log)
    require(build_log_path.is_file(), f'Missing release build log: {build_log_path}')
    build_log_bytes = build_log_path.read_bytes()
    build_log_text = re.sub(r'\x1b\[[0-9;]*m', '', text_bytes(build_log_bytes))
    task_match = re.search(r'(\d+) tasks in total: (\d+) executed, (\d+) up-to-date', build_log_text)
    require('BUILD SUCCESSFUL' in build_log_text and task_match is not None,
            'Release build log does not show a successful Hvigor build and task summary')
    tasks_total, tasks_executed, tasks_cached = map(int, task_match.groups())
    require(tasks_total == tasks_executed == EXPECTED_BUILD_TASKS and tasks_cached == 0,
            f'Release build must execute {EXPECTED_BUILD_TASKS} tasks, got {task_match.group(0)}')
    require(f'Verified build inputs: {EXPECTED_BUILD_INPUTS}' in build_log_text,
            'Build log does not confirm 80 verified input hashes')
    require(build['buildPath'] in build_log_text, 'Build log does not name the receipt buildPath')

    hap_path = ROOT / 'entry/build/default/outputs/default/entry-default-unsigned.hap'
    hap_bytes = hap_path.read_bytes()
    hap_hash = sha_bytes(hap_bytes)
    hap_size = len(hap_bytes)
    require(hap_hash == build['hapSha256'] == verification['sha256'] == source_manifest['hapSha256'],
            'Built HAP bytes disagree with one or more successful receipts')
    require(hap_size == build['hapBytes'] == verification['bytes'],
            'Built HAP size disagrees with build/HAP receipts')
    require(hap_hash in build_log_text and str(hap_size) in build_log_text,
            'Release build log does not report the receipt HAP hash and byte count')
    require(verification['bundleName'] == 'com.example.harmonyreader' and
            verification['moduleName'] == 'entry' and verification['noInternetPermission'] is True,
            'HAP verification receipt has an unexpected package identity or permission state')
    require('unsigned' in verification.get('signing', '').lower(),
            'HAP verification receipt does not identify an unsigned artifact')

    upstream_path = UPSTREAM / 'source-receipt.json'
    upstream = load(upstream_path)
    require(upstream.get('commit') == EXPECTED_UPSTREAM and upstream.get('allFilesVerified') is True,
            'Pinned upstream receipt must still identify the verified original source tag')
    for item in upstream['files']:
        data = (UPSTREAM / 'source' / item['path']).read_bytes()
        git_blob = hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()
        require(len(data) == item['bytes'] and sha_bytes(data) == item['sha256'] and
                git_blob == item['gitBlobSha1'], f'Upstream source snapshot/blob check failed: {item["path"]}')
        require(EXPECTED_UPSTREAM in item['url'], f'Upstream URL is not pinned to the receipt commit: {item["path"]}')

    prior = load(ROOT / 'tests/reading-style-20261215/final-verification.json')
    baseline = load(OUT / 'before/source-hashes.json')
    baseline_hap_path = ROOT / prior['artifact']
    require(prior['artifact'] == 'deliverables/PaperBoat-reading-style-20261215-unsigned.hap' and
            baseline['baselineArtifact'] == prior['artifact'], 'Baseline HAP path does not match prior receipt')
    baseline_hap_bytes = baseline_hap_path.read_bytes()
    baseline_hap_sha = sha_bytes(baseline_hap_bytes)
    baseline_hap_size = len(baseline_hap_bytes)
    require(baseline_hap_sha == prior['hapSha256'] == baseline['baselineHapSha256'] and
            baseline_hap_size == prior['hapBytes'] == baseline['baselineHapBytes'],
            'Original reading-style baseline HAP does not match its recorded size/SHA-256')
    require(prior['databaseVersion'] == baseline['databaseVersion'] == 9,
            'Database version baseline is not the expected unchanged v9')
    store_name = 'entry/src/main/ets/data/ReaderStore.ets'
    require(before_hashes.get(store_name) == current_hashes.get(store_name),
            'ReaderStore changed relative to the frozen baseline')
    store_text = checked_source(store_name).read_text(encoding='utf-8-sig')
    require(re.search(r'\bdb\.version\s*=\s*9\s*;', store_text) is not None,
            'Current ReaderStore does not retain database version 9')

    browser_dir = OUT / 'browser-final-02'
    browser_results_path = browser_dir / 'results.json'
    browser_diagnostics_path = browser_dir / 'diagnostics.json'
    browser = load(browser_results_path)
    diagnostics = load(browser_diagnostics_path)
    require(browser.get('passed') == EXPECTED_BROWSER_PASSES == len(browser.get('checks', [])),
            f'Expected exactly {EXPECTED_BROWSER_PASSES}/{EXPECTED_BROWSER_PASSES} Edge checks')
    require(browser.get('browser', '').startswith('Edg/159.'), 'Browser evidence is not from Edge 159')
    require(browser.get('arkwebDeviceTested') is False and diagnostics.get('arkwebDeviceTested') is False,
            'Browser evidence must remain clearly scoped to desktop Edge')
    require(browser.get('consoleErrors') == [] and browser.get('externalRequests') == [],
            'Edge success evidence contains normal console exceptions or external HTTP requests')
    require(diagnostics.get('consoleErrors') == [] and diagnostics.get('externalRequests') == [] and
            diagnostics.get('interceptionErrors') == [],
            'Edge diagnostics contain console, external request or interception failures')
    fulfilled = browser.get('fulfilledResources', [])
    require(fulfilled and diagnostics.get('fulfilledResources') == fulfilled,
            'Edge results and diagnostics do not agree on fulfilled packaged resources')
    served = {}
    for item in fulfilled:
        if item.get('injectedFault') or item.get('responseCode') != 200:
            continue
        name = item['name']
        source_name = 'entry/src/main/resources/rawfile/reader/' + name
        source = checked_source(source_name)
        require(sha(source) == item['sha256'] and source.stat().st_size == item['bytes'],
                f'Edge served resource no longer matches the packaged reader source: {name}')
        served[name] = item['sha256']
    require('reader.js' in served and 'vendor/foliate/paginator.js' in served,
            'Successful Edge evidence lacks the central reader assets')

    font_evidence = browser['customFonts']
    diag_font = diagnostics['customFonts']
    require(font_evidence['source'].lower().endswith('\\fonts\\arial.ttf') and
            font_evidence['extension'] == 'ttf' and font_evidence['bytes'] == EXPECTED_ARIAL_BYTES and
            font_evidence['sha256'] == EXPECTED_ARIAL_SHA256,
            'Edge evidence does not match the confirmed genuine Arial TTF size/hash')
    require(diag_font['source'] == font_evidence['source'] and diag_font['bytes'] == font_evidence['bytes'] and
            diag_font['sha256'] == font_evidence['sha256'], 'Edge result/diagnostic Arial evidence differs')
    genuine = next((case for case in font_evidence['cases'] if case.get('name') == 'genuine-system-font'), None)
    require(genuine is not None and genuine.get('receivedDigest') == EXPECTED_ARIAL_SHA256 and
            genuine.get('blob', {}).get('size') == EXPECTED_ARIAL_BYTES and
            genuine.get('blob', {}).get('type') == 'font/ttf',
            'Edge did not report successful decode/application of the genuine Arial TTF bytes')
    host_font_rechecked = False
    try:
        host_font = Path(font_evidence['source'])
        if host_font.is_file():
            font_bytes = host_font.read_bytes()
            require(len(font_bytes) == EXPECTED_ARIAL_BYTES and sha_bytes(font_bytes) == EXPECTED_ARIAL_SHA256,
                    'Host Arial font no longer matches the successful Edge evidence')
            host_font_rechecked = True
    except OSError:
        host_font_rechecked = False

    browser_runner = 'tests/engine-browser.mjs'
    browser_runner_hash = current_hashes.get(browser_runner)
    require(browser_runner_hash is not None and sha(checked_source(browser_runner)) == browser_runner_hash,
            'Final regression receipt does not bind the browser test runner source')

    prior_upstream = prior.get('upstreamCommit')
    require(prior_upstream == EXPECTED_UPSTREAM, 'Prior shipped source snapshot no longer names the pinned tag')
    prior_receipt_hash = sha(ROOT / 'tests/reading-style-20261215/upstream/source-receipt.json')
    require(prior.get('upstreamReceiptSha256') == prior_receipt_hash,
            'Prior final-verification no longer binds its original upstream source receipt')

    hdc_targets_path = OUT / 'hdc-targets.log'
    hdc_targets_bytes = hdc_targets_path.read_bytes()
    hdc_targets_text = hdc_targets_bytes.decode('utf-8-sig').strip()
    require(hdc_targets_text == '[Empty]',
            'Batch hdc-targets.log does not record an empty device target list')

    with zipfile.ZipFile(hap_path) as archive:
        require(archive.testzip() is None, 'HAP ZIP CRC verification failed')
        names = [item.filename for item in archive.infolist() if not item.is_dir()]
        require(len(names) == verification['packageEntries'], 'HAP package entry count differs from receipt')
        module_bytes = archive.read('module.json')
        module = json.loads(module_bytes.decode('utf-8-sig'))
        module_info = module['module']
        require(module['app']['bundleName'] == 'com.example.harmonyreader' and module_info['name'] == 'entry',
                'HAP module metadata package identity mismatch')
        permissions = module_info.get('requestPermissions', [])
        require(not any(item.get('name') == 'ohos.permission.INTERNET' for item in permissions),
                'HAP unexpectedly requests INTERNET permission')
        bytecode = archive.read('ets/modules.abc')
        require(len(bytecode) == verification['compiledArktsBytes'], 'ArkTS bytecode size differs from receipt')
        font_markers = [marker for marker in (b'ReaderFontLibrary', b'OpenTypeFont', b'FontFace') if marker in bytecode]
        require(font_markers, 'Compiled ArkTS bytecode has no recognizable custom-font implementation record')
        font_entries = [name for name in names if Path(name).suffix.lower() in {'.ttf', '.otf'}]
        sfnt_entries = []
        for name in names:
            payload = archive.read(name)
            if payload.startswith((b'\x00\x01\x00\x00', b'OTTO')):
                sfnt_entries.append(name)
        require(not font_entries and not sfnt_entries, 'A TTF/OTF font is embedded in the HAP')
        reader_source_paths = [name for name in regression_runtime
                               if name.startswith('entry/src/main/resources/rawfile/reader/')]
        require(len(reader_source_paths) == EXPECTED_READER_ASSETS == verification['verifiedReaderAssets'],
                f'Expected {EXPECTED_READER_ASSETS} receipt-verified reader resources')
        for source_name in reader_source_paths:
            archive_name = 'resources/rawfile/reader/' + source_name.split('/rawfile/reader/', 1)[1]
            require(archive.read(archive_name) == checked_source(source_name).read_bytes(),
                    f'HAP reader resource is not byte-identical to its source: {source_name}')

    changes = {'added': [], 'modified': [], 'deleted': []}
    for name in sorted(set(before_hashes) | set(current_hashes)):
        if name not in before_hashes:
            changes['added'].append(name)
        elif name not in current_hashes:
            changes['deleted'].append(name)
        elif before_hashes[name] != current_hashes[name]:
            changes['modified'].append(name)
    unknown = [name for name in set(before_hashes) | set(current_hashes) if scope_for(name) == 'other']
    require(not unknown, f'Unexpected paths outside source/test-runner snapshot: {sorted(unknown)}')
    source_names = [name for name in set(before_hashes) | set(current_hashes) if scope_for(name) == 'source']
    test_names = [name for name in set(before_hashes) | set(current_hashes) if scope_for(name) == 'test']
    source_diff = unified_review(source_names, before_hashes, current_hashes)
    test_diff = unified_review(test_names, before_hashes, current_hashes)

    baseline_manifest_bytes = (OUT / 'before/source-hashes.json').read_bytes()
    baseline_manifest_copy = OUT / 'baseline-source-hashes.json'
    before_record = load(OUT / 'before/source-hashes.json')
    require(load(baseline_manifest_copy) == before_record if baseline_manifest_copy.exists() else True,
            'Existing baseline source hash duplicate differs from baseline')

    reader_store_baseline = load(OUT / 'before/source-hashes.json')['sourceHashes'][store_name]
    require(reader_store_baseline == current_hashes[store_name], 'Database schema source changed from baseline')
    build_log_hash = sha_bytes(build_log_bytes)
    build_log_archive_name = 'build.log'
    artifact_relative = 'deliverables/PaperBoat-font-custom-20261215-unsigned.hap'
    artifact_path = ROOT / artifact_relative
    build_log_relative = build_log_path.relative_to(ROOT).as_posix()
    regression_relative = regression_dir.relative_to(ROOT).as_posix()
    browser_results_relative = browser_results_path.relative_to(ROOT).as_posix()
    browser_diagnostics_relative = browser_diagnostics_path.relative_to(ROOT).as_posix()
    upstream_hash = sha(upstream_path)
    regression_receipt_hash = sha(regression_receipt_path)
    runtime_test_names = sorted(set(changes['added'] + changes['modified'] + changes['deleted']))
    build_duration_match = re.search(r'BUILD SUCCESSFUL in ([^\r\n]+)', build_log_text)
    require(build_duration_match is not None, 'Release build duration is absent from build log')

    record = {
        'verifiedAt': verification.get('verifiedAt'),
        'batch': 'custom-fonts-20261215',
        'databaseVersion': 9,
        'migrationNeeded': False,
        'upstreamCommit': upstream['commit'],
        'upstreamFilesVerifiedThisBatch': len(upstream['files']),
        'upstreamReceipt': upstream_path.relative_to(ROOT).as_posix(),
        'upstreamReceiptSha256': upstream_hash,
        'upstreamSnapshotGitBlobsVerified': True,
        'buildReceiptSha256': sha(ENGINE / 'build-workspace.json'),
        'hapVerificationReceiptSha256': sha(ENGINE / 'hap-verification.json'),
        'sourceManifestSha256': sha(ENGINE / 'source-manifest.json'),
        'baselineArtifact': prior['artifact'],
        'baselineHapBytes': baseline_hap_size,
        'baselineHapSha256': baseline_hap_sha,
        'baselineManifestSha256': sha(OUT / 'before/source-hashes.json'),
        'baselineManifestCopy': 'tests/font-custom-20261215/baseline-source-hashes.json',
        'frozenSourceTestFiles': len(before_hashes),
        'changedRuntimeTestFiles': runtime_test_names,
        'sourceChanges': changes,
        'sourcesMatchFinalRegression': True,
        'regressionReceipt': (regression_dir / 'host-runs.json').relative_to(ROOT).as_posix(),
        'regressionReceiptSha256': regression_receipt_hash,
        'regressionSourceHashCount': len(current_hashes),
        'regressionRunnerSha256': sha(checked_source('tools/run-regression.mjs'))
            if 'tools/run-regression.mjs' in current_hashes else None,
        'browserRunnerSha256CapturedByRegression': browser_runner_hash,
        'host': [{key: run[key] for key in ('name', 'tests', 'passed', 'exitCode', 'logSha256') if key in run}
                 for run in regression['runs']],
        'sourceDiffSha256': sha_bytes(source_diff),
        'testDiffSha256': sha_bytes(test_diff),
        'browser': {
            'passed': browser['passed'],
            'version': browser['browser'],
            'results': browser_results_relative,
            'resultsSha256': sha(browser_results_path),
            'diagnostics': browser_diagnostics_relative,
            'diagnosticsSha256': sha(browser_diagnostics_path),
            'exitCodeRecordedInBrowserJson': False,
            'servedPackagedResources': dict(sorted(served.items())),
            'runnerSha256CapturedByRegression': browser_runner_hash,
            'externalHttpRequests': 0,
            'normalConsoleExceptions': 0,
            'interceptionErrors': 0,
            'arkwebDeviceTested': False,
            'genuineArial': {
                'path': font_evidence['source'], 'extension': 'ttf', 'bytes': EXPECTED_ARIAL_BYTES,
                'sha256': EXPECTED_ARIAL_SHA256, 'hostFileRecheckedDuringArchive': host_font_rechecked,
                'edgeFontFaceDecodedAndApplied': True,
            },
            'otfDecode': {
                'status': 'not-established',
                'detail': 'This successful run used genuine Arial TTF bytes. The deliberate decode-failure payload is plain text, not a genuine OTF; no genuine OTF decode claim is made.',
            },
        },
        'buildInputs': len(build_inputs),
        'buildTasks': tasks_total,
        'buildTasksExecuted': tasks_executed,
        'buildTasksUpToDate': tasks_cached,
        'buildDuration': build_duration_match.group(1).strip(),
        'buildLog': build_log_relative,
        'buildLogSha256': build_log_hash,
        'buildLogArchive': (OUT / build_log_archive_name).relative_to(ROOT).as_posix(),
        'artifact': artifact_relative,
        'hapBytes': hap_size,
        'hapSha256': hap_hash,
        'compiledArktsBytes': len(bytecode),
        'compiledFontMarkers': [marker.decode('ascii') for marker in font_markers],
        'readerAssets': len(reader_source_paths),
        'packageEntries': len(names),
        'zipCrcVerified': True,
        'hapContainsTtfOrOtf': False,
        'noInternetPermission': True,
        'signed': False,
        'hdcTargets': hdc_targets_text,
        'hdcTargetsLog': hdc_targets_path.relative_to(ROOT).as_posix(),
        'hdcTargetsLogSha256': sha_bytes(hdc_targets_bytes),
        'harmonyDeviceAcceptance': False,
        'originalClientRoundtrip': False,
        'knownLimitations': [
            'Custom font catalog generation has no garbage collection for unreferenced catalog generations.',
            'Files are fsynced; containing directories are not fsynced, so power-loss directory-entry durability is not guaranteed.',
            'Remote fonts and Custom CSS are not supported.',
            'The Edge results and diagnostics contain no browser-runner source hash; the runner hash is captured by the final host regression receipt, but the browser JSON cannot prove it executed those exact source bytes.',
            'Genuine Arial TTF decode is evidenced; genuine OTF decode is not established by this run.',
            'The browser run is Edge 159 on desktop and does not establish ArkWeb device acceptance.',
        ] + ([] if host_font_rechecked else [
            'The host Arial path could not be re-read during archiving; the recorded size/hash and successful FontFace application are bound to the Edge result/diagnostics JSON.'
        ]),
    }

    # The shipped baseline is checked again after the planned writes to ensure
    # the old deliverable and frozen baseline snapshots remain byte-identical.
    planned = {}
    plan_save(planned, baseline_manifest_copy, baseline_manifest_bytes)
    for name, digest in current_hashes.items():
        source = checked_source(name)
        require(sha(source) == digest, f'Source changed during archive preparation: {name}')
        plan_save(planned, OUT / 'after' / name, source.read_bytes())
    after_hash_manifest = {
        'batch': 'custom-fonts-20261215',
        'regressionReceipt': (regression_dir / 'host-runs.json').relative_to(ROOT).as_posix(),
        'sourceFileCount': len(current_hashes),
        'sourceHashes': current_hashes,
    }
    plan_save(planned, OUT / 'after/source-hashes.json',
              (json.dumps(after_hash_manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    plan_save(planned, OUT / 'source-changes.json',
              (json.dumps(changes, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    plan_save(planned, OUT / 'source-review.diff', source_diff)
    plan_save(planned, OUT / 'test-review.diff', test_diff)
    plan_save(planned, OUT / 'build-workspace.json', (ENGINE / 'build-workspace.json').read_bytes())
    plan_save(planned, OUT / 'hap-verification.json', (ENGINE / 'hap-verification.json').read_bytes())
    plan_save(planned, OUT / 'source-manifest.json', (ENGINE / 'source-manifest.json').read_bytes())
    plan_save(planned, OUT / build_log_archive_name, build_log_bytes)
    plan_save(planned, artifact_path, hap_bytes)
    plan_save(planned, OUT / 'final-verification.json',
              (json.dumps(record, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))

    archive_commit(planned)

    require(sha(baseline_hap_path) == baseline_hap_sha and baseline_hap_path.stat().st_size == baseline_hap_size,
            'Original reading-style HAP changed during final archiving')
    require(sha(OUT / 'before/source-hashes.json') == sha_bytes(baseline_manifest_bytes),
            'Frozen baseline source-hashes.json changed during final archiving')
    require(load(baseline_manifest_copy) == before_record,
            'Archived duplicate baseline source-hashes.json does not match its original')
    require(sha(artifact_path) == hap_hash and artifact_path.stat().st_size == hap_size,
            'New deliverable HAP copy failed its post-write size/hash check')
    print(json.dumps({
        'status': 'archived',
        'regression': regression_relative,
        'hostTests': host['passed'],
        'statisticsTests': statistics['passed'],
        'browserPassed': browser['passed'],
        'buildTasksExecuted': tasks_executed,
        'buildInputs': len(build_inputs),
        'hapBytes': hap_size,
        'hapSha256': hap_hash,
        'artifact': artifact_relative,
        'createdPaths': [path.relative_to(ROOT).as_posix() for path in planned],
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
