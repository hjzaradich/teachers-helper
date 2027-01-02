import { useState } from 'react';
import { toNumber } from '../../../../../shared/labs/draft';
import { numberText } from '../../../../../shared/labs/words';
import { ErrorText } from '../../../components/ErrorText';
import { useQuery } from '../../../hooks/useQuery';
import { useLibrary } from '../../library/useLibrary';
import { AskForm, UnitMenu, UnitName, unitStillThere } from './AskForm';
import { AskField } from './fields';
import { firstProblem, OUTLINE_LIMITS } from './limits';
import { MaterialPicker, problemWithFiles, type TickedFile } from './MaterialPicker';
import { problemWithTopics, TopicPicker } from './TopicPicker';
import { movedTo, useAskForm, type AskFormProps, type UnitTyped } from './useAskForm';

interface OutlineTyped extends UnitTyped {
  unit: string;
  topic: string;
  classMinutes: string;
  days: string;
  notes: string;
  /** Files of the unit, in the order she ticked them. */
  ticked: TickedFile[];
  /** Of her comment bank. One that she has deleted there since may still be among them: see `topicsOf`. */
  topics: string[];
}

export function OutlineForm(props: AskFormProps<'lesson-outline'>) {
  const { ask, files, unit, units } = props;
  const library = useLibrary();
  const before = ask?.input.misconceptions ?? [];

  /** What goes: nothing that is offered no more. While the bank is not there to compare with, the main process does that. */
  const topicsOf = ({ topics }: OutlineTyped): string[] =>
    bank ? topics.filter((topic) => bank.includes(topic) || before.includes(topic)) : topics;

  const form = useAskForm<OutlineTyped>({
    type: 'lesson-outline',
    props,
    start: () => (ask ? typedFrom(ask, files) : blank(unit)),
    arrive: (typed) => (unit && unit.id !== typed.unitId ? { ...movedTo(typed, unit), ticked: [] } : typed),
    read: (typed) => {
      const unitId = unitStillThere(typed.unitId, units);
      const problem = firstProblem(typed, OUTLINE_LIMITS) ?? problemWithFiles(typed.ticked, unitId, library.data) ?? problemWithTopics(topicsOf(typed));
      if (problem) return { problem };
      return {
        type: 'lesson-outline',
        unitId,
        input: {
          topic: typed.topic,
          unit: typed.unit,
          classMinutes: toNumber(typed.classMinutes),
          days: toNumber(typed.days),
          misconceptions: topicsOf(typed),
          notes: typed.notes,
        },
        materialIds: typed.ticked.map(({ id }) => id),
      };
    },
  });
  const { typed, set } = form;
  const labels = useQuery('handoff:topicLabels', { unitId: unitStillThere(typed.unitId, units) }, ['comment', 'unit']);
  // The last list stays until that of another unit is there, which has the same topics in another order.
  const [lastBank, setLastBank] = useState(labels.data);
  if (labels.data && labels.data !== lastBank) setLastBank(labels.data);
  const bank = labels.data ?? lastBank;
  const [topicsOpen, setTopicsOpen] = useState(typed.topics.length > 0);
  /** For a field of its own. */
  const field = (name: keyof typeof OUTLINE_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: OUTLINE_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <AskForm form={form}>
      <UnitMenu
        typed={typed}
        units={units}
        // The files of one unit are not those of another.
        set={(patch) => set(patch.unitId === typed.unitId ? patch : { ...patch, ticked: [] })}
      />
      <UnitName value={typed.unit} limit={OUTLINE_LIMITS.unit} onChange={(name) => set({ unit: name })} />
      <AskField {...field('topic')} label="Topic" help="What the lesson is about, or the question it answers." long />
      <div className="ask-line">
        <AskField {...field('classMinutes')} label="Minutes in a class" />
        <AskField {...field('days')} label="Days" />
      </div>
      <ErrorText text={library.error} />
      <MaterialPicker
        library={library.data}
        unitId={unitStillThere(typed.unitId, units)}
        ticked={typed.ticked}
        onChange={(ticked) => set({ ticked })}
      />
      <ErrorText text={labels.error} />
      {bank && (
        <TopicPicker
          bank={bank}
          before={before}
          ticked={topicsOf(typed)}
          onChange={(topics) => set({ topics })}
          open={topicsOpen}
          onOpen={setTopicsOpen}
        />
      )}
      <AskField {...field('notes')} label="Anything else" help="Such as what students know already." long />
    </AskForm>
  );
}

const blank = (unit: AskFormProps['unit']): OutlineTyped => ({
  unitId: unit?.id ?? null,
  unit: unit?.name ?? '',
  topic: '',
  classMinutes: '50',
  days: '1',
  notes: '',
  ticked: [],
  topics: [],
});

const typedFrom = ({ unitId, input }: NonNullable<AskFormProps<'lesson-outline'>['ask']>, files: AskFormProps['files']): OutlineTyped => ({
  unitId,
  unit: input.unit,
  topic: input.topic,
  classMinutes: numberText(input.classMinutes),
  days: numberText(input.days),
  notes: input.notes,
  ticked: files.map(({ materialId, name, complete }) => ({ id: materialId, name, cut: !complete })),
  topics: input.misconceptions,
});
