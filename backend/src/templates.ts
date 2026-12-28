export interface DocumentationTemplate {
  id: string;
  category: 'PFLEGEVERLAUF' | 'MEDIKATION' | 'HYGIENE' | 'BEOBACHTUNG' | 'SONSTIGES';
  title: string;
  content: string;
}

export const documentationTemplates: DocumentationTemplate[] = [
  {
    id: 'pflegeanamnese',
    category: 'PFLEGEVERLAUF',
    title: 'Pflegeanamnese / Erstbesuch',
    content: `Besuchsdatum: [Datum]
Dokumentiert durch: [Name]
Informanten: [Patient/in / Angehörige / Arzt]

1. Persönliche Daten und Lebensgeschichte
[Angaben zur Biografie, Wohnsituation zu Hause, Angehörigen]

2. Gesundheitliche Situation
[Diagnosen, Vorerkrankungen, aktuelle Beschwerden]

3. Mobilität und Selbstständigkeit
[Mobilität, Hilfebedarf bei Körperpflege, Essen, Toilettengang]

4. Pflegebedarf und Ziele
[Festgestellter Pflegebedarf, vereinbarte Ziele]

5. Vereinbarte Maßnahmen
[Konkrete Pflege- und Betreuungsmaßnahmen],`,
  },
  {
    id: 'pflegebericht',
    category: 'PFLEGEVERLAUF',
    title: 'Pflegebericht / Besuchsdokumentation',
    content: `Datum / Besuch: [Datum, Uhrzeit]
Dokumentiert durch: [Name]

1. Ausgangslage / Zustand zu Besuchsbeginn
[Zustand, besondere Vorkommnisse]

2. Durchgeführte Pflege beim Hausbesuch
[Körperpflege, Mobilisation, Mahlzeiten, Beschäftigungen]

3. Beobachtungen und Auffälligkeiten
[Verhalten, Stimmung, Schmerzen, Hautzustand]

4. Vereinbarungen / Übergaben an nächsten Besuch / nächste Schicht
[Offene Punkte, Absprachen],`,
  },
  {
    id: 'medikamentengabe',
    category: 'MEDIKATION',
    title: 'Medikamentengabe-Dokumentation',
    content: `Datum: [Datum]
Dokumentiert durch: [Name]

Medikament | Dosis | Uhrzeit | Verabreicht durch | Bemerkungen
[Name]     | [z. B. 1 Tablette] | [HH:MM] | [Name] | [z. B. zu den Mahlzeiten]

Besonderheiten / Zwischenfälle:
[z. B. Tablette nicht eingenommen, Grund, Information an Arzt],`,
  },
  {
    id: 'hygienescheck',
    category: 'HYGIENE',
    title: 'Hygienescheck',
    content: `Datum / Ort: [Datum, z. B. Wohnung des Patienten]
Geprüft durch: [Name]

Checkliste:
[ ] Händedesinfektion durchgeführt
[ ] Schutzkleidung bereitgestellt und genutzt
[ ] Oberflächen / Kontaktflächen desinfiziert
[ ] Wäsche / Textilwechsel ordnungsgemäß
[ ] Abfall ordnungsgemäß entsorgt
[ ] Desinfektionsmittel ausreichend vorhanden

Feststellungen / Maßnahmen:
[Auffälligkeiten und eingeleitete Maßnahmen],`,
  },
  {
    id: 'wunddokumentation',
    category: 'BEOBACHTUNG',
    title: 'Wunddokumentation',
    content: `Datum: [Datum]
Dokumentiert durch: [Name]

1. Lokalisation und Art der Wunde
[Lage, Art der Wunde]

2. Wundbeschreibung
[Größe, Wundrand, Wundbett, Exsudat, Geruch]

3. Durchgeführte Versorgung
[Verbandwechsel, verwendetes Material]

4. Weitere Beobachtungen / ärztliche Information
[Verlauf, falls nötig Information an Arzt],`,
  },
];
