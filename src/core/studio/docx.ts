// Master document. Regenerated on every approval so Basic_Data always holds a
// current, human-readable record of the title and everything the AI produced.
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  PROJECT_TYPE_LABEL,
  STUDIO_STAGE_LABEL,
  type StudioApproval,
  type StudioBible,
  type StudioFormatSettings,
  type StudioProjectType,
  type StudioSnapshot,
  type StudioSummary,
} from '../../shared/studio';

export interface MasterDocInput {
  projectId: string;
  title: string;
  type: StudioProjectType;
  format: StudioFormatSettings;
  progressText: string;
  snapshot: StudioSnapshot;
  approvals: StudioApproval[];
  bible: StudioBible;
  summaries: StudioSummary[];
}

interface DocScene {
  idx: number;
  chapter: string;
  narration: string;
  imgPrompt: string;
  dialogue: { speaker: string; text: string }[];
}

interface DocEntity {
  name: string;
  description: string;
}

function asScenes(snapshot: StudioSnapshot): DocScene[] {
  const project = snapshot.project as { scenes?: unknown } | null | undefined;
  if (!Array.isArray(project?.scenes)) return [];
  return (project.scenes as Record<string, unknown>[]).map((scene, index) => ({
    idx: Number.isFinite(Number(scene.idx)) ? Number(scene.idx) : index,
    chapter: String(scene.chapter ?? ''),
    narration: String(scene.narration ?? ''),
    imgPrompt: String(scene.imgPrompt ?? ''),
    dialogue: Array.isArray(scene.dialogue)
      ? (scene.dialogue as Record<string, unknown>[]).map((line) => ({
          speaker: String(line.speaker ?? ''),
          text: String(line.text ?? ''),
        }))
      : [],
  }));
}

function asEntities(snapshot: StudioSnapshot, key: 'cast' | 'places'): DocEntity[] {
  const project = snapshot.project as Record<string, unknown> | null | undefined;
  const list = project?.[key];
  if (!Array.isArray(list)) return [];
  return list.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return { name: String(item.name ?? ''), description: String(item.description ?? '') };
  });
}

function paragraphs(text: string, style?: string): Paragraph[] {
  const blocks = String(text ?? '').split(/\r?\n\r?\n+/);
  const out: Paragraph[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length === 0) continue;
    out.push(
      new Paragraph({
        style,
        children: [new TextRun({ text: lines.join(' '), size: 22 })],
        spacing: { after: 120 },
      }),
    );
  }
  return out;
}

function cell(text: string, header = false): TableCell {
  return new TableCell({
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold: header, size: 20 })],
      }),
    ],
  });
}

function table(headers: string[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: headers.map((header) => cell(header, true)) }),
      ...rows.map((row) => new TableRow({ children: row.map((value) => cell(value)) })),
    ],
  });
}

export function buildMasterDoc(input: MasterDocInput): Document {
  const form = (input.snapshot.form ?? {}) as Record<string, unknown>;
  const scenes = asScenes(input.snapshot);
  const cast = asEntities(input.snapshot, 'cast');
  const places = asEntities(input.snapshot, 'places');
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: input.title, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${PROJECT_TYPE_LABEL[input.type]} · ${input.progressText} · project ${input.projectId}`,
          color: '475569',
          size: 20,
        }),
      ],
      spacing: { after: 240 },
    }),
  ];

  children.push(new Paragraph({ text: 'Inputs', heading: HeadingLevel.HEADING_1 }));
  const inputRows: string[][] = [
    ['Title', input.title],
    ['Type', PROJECT_TYPE_LABEL[input.type]],
    ['Progress', input.progressText],
    ['Target', `${input.format.episodeSeconds}s per episode/part`],
    ['Topic', String(form.topic ?? '')],
  ];
  children.push(table(['Field', 'Value'], inputRows));

  children.push(new Paragraph({ text: 'Script', heading: HeadingLevel.HEADING_1 }));
  const script = String(form.script ?? '').trim();
  children.push(...(script ? paragraphs(script) : [new Paragraph({ text: 'No script yet.' })]));

  children.push(new Paragraph({ text: 'Cast', heading: HeadingLevel.HEADING_1 }));
  children.push(
    cast.length
      ? table(['Name', 'Description'], cast.map((entry) => [entry.name, entry.description]))
      : new Paragraph({ text: 'No cast yet.' }),
  );

  children.push(new Paragraph({ text: 'Places', heading: HeadingLevel.HEADING_1 }));
  children.push(
    places.length
      ? table(['Name', 'Description'], places.map((entry) => [entry.name, entry.description]))
      : new Paragraph({ text: 'No places yet.' }),
  );

  children.push(new Paragraph({ text: 'Storyboard', heading: HeadingLevel.HEADING_1 }));
  children.push(
    scenes.length
      ? table(
          ['Scene', 'Chapter', 'Narration', 'Image prompt'],
          scenes.map((scene) => [
            String(scene.idx + 1),
            scene.chapter,
            [scene.narration, ...scene.dialogue.map((line) => `${line.speaker}: ${line.text}`)].join(' / '),
            scene.imgPrompt,
          ]),
        )
      : new Paragraph({ text: 'No scenes yet.' }),
  );

  children.push(new Paragraph({ text: 'Accepted AI data', heading: HeadingLevel.HEADING_1 }));
  children.push(
    new Paragraph({
      text:
        'Voice, look, music and build settings are captured in the app; the accepted stage approvals below ' +
        'record which version of each part is final.',
    }),
  );

  children.push(new Paragraph({ text: 'Stage approvals', heading: HeadingLevel.HEADING_1 }));
  children.push(
    input.approvals.length
      ? table(
          ['Stage', 'Approved by', 'When', 'Version'],
          [...input.approvals]
            .sort((a, b) => a.time - b.time)
            .map((approval) => [
              STUDIO_STAGE_LABEL[approval.stage],
              approval.user,
              new Date(approval.time).toISOString(),
              approval.versionHash.slice(0, 12),
            ]),
        )
      : new Paragraph({ text: 'Nothing approved yet.' }),
  );

  children.push(new Paragraph({ text: 'Continuity', heading: HeadingLevel.HEADING_1 }));
  children.push(new Paragraph({ text: 'Story bible', heading: HeadingLevel.HEADING_2 }));
  children.push(...(input.bible.text.trim() ? paragraphs(input.bible.text) : [new Paragraph({ text: 'No bible yet.' })]));

  for (const summary of [...input.summaries].sort((a, b) => a.season - b.season || a.episode - b.episode)) {
    children.push(
      new Paragraph({
        text: `S${summary.season} E${summary.episode}${summary.approved ? '' : ' (draft)'}`,
        heading: HeadingLevel.HEADING_2,
      }),
    );
    if (summary.events.length) children.push(new Paragraph({ text: 'Events: ' + summary.events.join('; ') }));
    if (summary.characterStates.length) {
      children.push(
        new Paragraph({
          text:
            'Character states: ' +
            summary.characterStates.map((state) => `${state.character}: ${state.state}`).join('; '),
        }),
      );
    }
    if (summary.relationshipChanges.length) {
      children.push(
        new Paragraph({
          text:
            'Relationships: ' +
            summary.relationshipChanges.map((change) => `${change.pair}: ${change.change}`).join('; '),
        }),
      );
    }
    if (summary.openThreads.length) children.push(new Paragraph({ text: 'Open threads: ' + summary.openThreads.join('; ') }));
    if (summary.sceneCitations.length) {
      children.push(new Paragraph({ text: 'Scenes: ' + summary.sceneCitations.join(', ') }));
    }
  }

  children.push(
    new Paragraph({
      text: `Generated ${new Date().toISOString()} by Lowend AI Video.`,
      spacing: { before: 240 },
    }),
  );

  return new Document({
    creator: 'Lowend AI Video',
    title: input.title,
    description: `${PROJECT_TYPE_LABEL[input.type]} master document`,
    sections: [{ children }],
  });
}

export async function masterDocBuffer(input: MasterDocInput): Promise<Buffer> {
  return Packer.toBuffer(buildMasterDoc(input));
}
