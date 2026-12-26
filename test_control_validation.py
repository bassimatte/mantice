"""Audit the editor against the validator shared by Pages and FastAPI."""
import re
import subprocess
import unittest
from pathlib import Path

from engine import preset_client as client
from engine.preset_loader import load_preset

ROOT = Path(__file__).resolve().parent
HTML = (ROOT / 'engine/static/index.html').read_text(encoding='utf8')
SAMPLES = ROOT / 'samples'


def points(low, high, step):
    low, high, step = map(float, (low, high, step))
    return low, round(low + step * round((high-low)/(2*step)), 8), high


def controls():
    ranges = {}
    for key, lo, hi, step in re.findall(
            r'id="([\w-]+)"(?: value="[^"]*")? min="([-\d.]+)" max="([-\d.]+)"(?: step="([\d.]+)")?', HTML):
        if key in {'seed-value', 'preset-gesture-slider', 'live-xfade', 'mutate-amount', 'dsp-damping'}:
            continue  # UI macros or transport settings, not coefficient inputs
        ranges.setdefault(key, points(lo, hi, step or 1))
    for key, lo, hi, step in re.findall(
            r"id: '(\w+)', label: .*?min: ([-\d.]+), max: ([-\d.]+), step: ([\d.]+)", HTML):
        ranges.setdefault('lp-'+key, points(lo, hi, step))
    for key, block in re.findall(r'<select id="([\w-]+)"[^>]*>(.*?)</select>', HTML, re.S):
        if key in {'reverb-space', 'shimmer-pitch'} or key.startswith('lp-'):
            values = re.findall(r'<option value="([\w-]+)"', block)
            if values and key != 'lp-type':
                ranges[key] = values
    return ranges


def global_key(key):
    if key in {'saturation-slider', 'duration'}:
        return None, key.split('-')[0]
    group, field = key.split('-', 1)
    if key == 'eq-low-cut':
        return 'master', 'eq_low_cut_hz'
    if group in ('eq', 'comp', 'output'):
        return 'master', key.replace('-', '_') + ('' if field.endswith(('hz','-q')) or field == 'ratio'
            else '_ms' if field in ('attack','release') else '_db')
    return group, {'mod-depth':'modulation_depth', 'pre-delay':'pre_delay_ms', 'pitch':'pitch_semitones',
                   'beat':'beat_hz', 'carrier':'carrier_hz', 'carrier-amp':'carrier_amplitude'}.get(field, field.replace('-', '_'))


class ControlValidation(unittest.TestCase):
    def test_factory_controls(self):
        files = [f for f in subprocess.check_output(['git','ls-files','presets/*.yaml'], cwd=ROOT,
                 text=True).splitlines() if not f.startswith('presets/generated/')]
        self.assertGreaterEqual(len(files), 74)
        fields = controls()
        curves = re.findall(r"key: '(\w+)',\s+label: .*?min:\s*([-\d.]+),\s+max:\s*([-\d.]+),\s+step:\s*([\d.]+)",
                            HTML.split('const GLOBAL_AUTO_PARAMS =')[1].split('function getGlobalAutoPresetVal')[0])
        self.assertEqual(len(curves), 16)
        self.assertIn("duration", fields)
        n = 0
        for file in files:
            params = client._preset_to_ui_params(load_preset(str(ROOT / file)))
            # The HTML trim slider bounds legacy full-tail values before submission.
            params['reverb']['decay_trim'] = min(1, params['reverb']['decay_trim'])
            def check(target, key, values):
                nonlocal n
                saved = target.copy()
                for value in values:
                    target[key] = value
                    issue = client._browser_validation(params, client._ui_params_to_preset(params), SAMPLES)
                    self.assertIsNone(issue, (file, key, value, issue))
                    n += 1
                target.clear()
                target.update(saved)

            for group in ('earth','air','reverb','binaural'):
                check(params[group], 'enabled', [False, True])
                params[group]['enabled'] = True
            params['shimmer']['wet'] = params['flanger']['wet'] = 0.5
            check(params['binaural'], 'method', ['carrier','detune'])
            for name, values in fields.items():
                if name.startswith('lp-'):
                    continue
                group, key = global_key(name)
                target = params[group] if group else params
                self.assertIn(key, target)
                check(target, key, values)
            for layer in params['layers']:
                layer['phaser_wet'] = 0.5
                kind = layer['type']
                for name, values in fields.items():
                    if not name.startswith('lp-'):
                        continue
                    key = name[3:]
                    if key.startswith('wavetable_') and kind != 'wavetable':
                        continue
                    if key == 'voices' and kind in ('subtractive','wavetable'):
                        values = [1,4,8]
                    if key in ('wavetable_unison_spread','wavetable_unison_blend','wavetable_position'):
                        values = [0,0.5,1]
                    if key in ('quadrant','trajectory','spatial-speed'):
                        check(layer['spatial_motion'], {'trajectory':'trajectory_x','spatial-speed':'speed'}.get(key,key), values)
                    else:
                        check(layer, key, values)
                for tone in ('lp','hp','bp'):
                    original = layer.copy()
                    layer.update(filter_type=tone, filter_lfo_depth=1, filter_lfo_rate=5)
                    check(layer, 'filter_lfo_shape', fields['lp-filter_lfo_shape'])
                    layer.clear()
                    layer.update(original)
                if kind == 'wavetable':
                    layer.update(wavetable_scan_start=0, wavetable_scan_end=1)
                    for key in ('wavetable_scan_start','wavetable_scan_end','wavetable_position'):
                        check(layer, key, [0,0.5,1])
                    check(layer, 'wavetable_scan_rate', [0,10,20,100])
                    check(layer, 'wavetable_tremor_amount', [0,127,255])
                    check(layer, 'wavetable_scan_mode', ['static','pingpong','smooth_random','forward','reverse','sine'])
                for key, lo, hi, step in curves:
                    target = params if key in client._GLOBAL_CURVES else layer
                    check(target, 'automation', [{key:dict(enabled=True,start=v,end=v)} for v in points(lo,hi,step)])
        print(len(files), 'presets,', n, 'individual validation cases')

    def test_rejections(self):
        for key, value, rule in [('filter_lfo_shape','private-name','choice'),('filter_lfo_rate',5.01,'range'),
                                 ('voices',65,'range'),('phaser_wet',1.2,'range'),('ratios',[], 'range')]:
            result = client.browser_config_response({'layers':[{key:value}]}, SAMPLES, {})
            self.assertEqual(result, {'ok':False,'validation':{'field':key,'rule':rule}})
        bad = {'layers':[{'automation':{'private-name':{'enabled':True}}}]}
        self.assertEqual(client.browser_config_response(bad,SAMPLES,{})['validation'],
                         {'field':'automation','rule':'curve'})
