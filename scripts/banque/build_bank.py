"""Construit la banque d'images de l'app à partir de free-exercise-db (domaine public, Unlicense).
Usage : python build_bank.py <dossier free-exercise-db> <mapping.json> <dossier web/public/banque>"""
import json, os, sys
from PIL import Image

src, mapping_path, out = sys.argv[1:4]
data = json.load(open(os.path.join(src, 'dist', 'exercises.json'), encoding='utf-8'))
mapping = json.load(open(mapping_path, encoding='utf-8'))
fr_of = {}
for fr, i in mapping.items():
    fr_of.setdefault(i, []).append(fr)

EQUIP = {'barbell': 'barre', 'dumbbell': 'haltères', 'other': 'autre', 'body only': 'poids du corps', 'cable': 'poulie', 'machine': 'machine', 'kettlebells': 'kettlebell', 'bands': 'élastique', 'medicine ball': 'médecine-ball', 'exercise ball': 'swiss ball', 'foam roll': 'rouleau', 'e-z curl bar': 'barre EZ'}
MUSCLE = {'quadriceps': 'quadriceps', 'shoulders': 'épaules', 'abdominals': 'abdos', 'chest': 'pectoraux', 'hamstrings': 'ischios', 'triceps': 'triceps', 'biceps': 'biceps', 'lats': 'dorsaux', 'middle back': 'milieu du dos', 'calves': 'mollets', 'lower back': 'lombaires', 'forearms': 'avant-bras', 'glutes': 'fessiers', 'traps': 'trapèzes', 'adductors': 'adducteurs', 'neck': 'cou', 'abductors': 'abducteurs'}
KIND = {'strength': 'musculation', 'stretching': 'étirement', 'plyometrics': 'pliométrie', 'powerlifting': 'force athlétique', 'olympic weightlifting': 'haltérophilie', 'strongman': 'strongman', 'cardio': 'cardio'}

os.makedirs(out, exist_ok=True)
index, total = [], 0
for x in data:
    if len(x['images']) < 1:
        continue
    folder = os.path.join(out, x['id'])
    os.makedirs(folder, exist_ok=True)
    for n, rel in enumerate(x['images'][:2]):
        im = Image.open(os.path.join(src, 'exercises', rel)).convert('RGB')
        if im.width > 480:
            im = im.resize((480, round(im.height * 480 / im.width)), Image.LANCZOS)
        path = os.path.join(folder, f'{n}.webp')
        im.save(path, 'WEBP', quality=72, method=6)
        total += os.path.getsize(path)
    index.append({
        'id': x['id'],
        'n': x['name'],
        'f': ' / '.join(fr_of.get(x['id'], [])),
        'm': ', '.join(MUSCLE.get(m, m) for m in x['primaryMuscles']),
        'e': EQUIP.get(x['equipment'] or 'other', 'autre'),
        'k': KIND.get(x['category'], x['category']),
        'i': min(2, len(x['images'])),
    })
# Les exercices déjà connus en français d'abord, puis l'ordre alphabétique.
index.sort(key=lambda e: (e['f'] == '', e['n'].lower()))
json.dump(index, open(os.path.join(out, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(index), 'exercices,', round(total / 1e6, 1), 'Mo d’images')
