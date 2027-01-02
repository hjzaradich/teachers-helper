import { toNumber } from '../../../../../shared/labs/draft';
import { numberText } from '../../../../../shared/labs/words';
import { AskForm, UnitMenu, UnitName, unitStillThere } from './AskForm';
import { AskField } from './fields';
import { firstProblem, QUESTION_LIMITS, type FieldProblem } from './limits';
import { useAskForm, type AskFormProps, type UnitTyped } from './useAskForm';

interface QuestionsTyped extends UnitTyped {
  unit: string;
  topic: string;
  hooks: string;
  checkIns: string;
  notes: string;
}

export function QuestionsForm(props: AskFormProps<'question-set'>) {
  const { ask, unit, units } = props;
  const form = useAskForm<QuestionsTyped>({
    type: 'question-set',
    props,
    start: () => (ask ? typedFrom(ask) : blank(unit)),
    read: (typed) => {
      const problem = firstProblem(typed, QUESTION_LIMITS) ?? problemWithNothing(typed);
      if (problem) return { problem };
      return {
        type: 'question-set',
        unitId: unitStillThere(typed.unitId, units),
        input: {
          unit: typed.unit,
          topic: typed.topic,
          hooks: toNumber(typed.hooks),
          checkIns: toNumber(typed.checkIns),
          notes: typed.notes,
        },
      };
    },
  });
  const { typed, set } = form;
  /** For a field of its own. */
  const field = (name: keyof typeof QUESTION_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: QUESTION_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <AskForm form={form}>
      <UnitMenu typed={typed} units={units} set={set} />
      <UnitName value={typed.unit} limit={QUESTION_LIMITS.unit} onChange={(name) => set({ unit: name })} />
      <AskField {...field('topic')} label="Topic" help="Leave it empty for questions about the whole unit." long />
      <AskField {...field('hooks')} label="Opening questions" help="To start a lesson with." />
      <AskField {...field('checkIns')} label="Check-in questions" help="To see what students understand." />
      <AskField {...field('notes')} label="Anything else" help="Such as what students know already." long />
    </AskForm>
  );
}

/** Each field can be right on its own and there is still nothing to ask for. */
function problemWithNothing({ unit, topic, hooks, checkIns }: QuestionsTyped): FieldProblem | null {
  if (unit.trim() === '' && topic.trim() === '') {
    return { field: 'topic', text: 'and “Name of the unit” are both empty. Fill in one of them' };
  }
  if (toNumber(hooks) + toNumber(checkIns) === 0) {
    return { field: 'hooks', text: 'and “Check-in questions” are both 0. Ask for at least one' };
  }
  return null;
}

const blank = (unit: AskFormProps['unit']): QuestionsTyped => ({
  unitId: unit?.id ?? null,
  unit: unit?.name ?? '',
  topic: '',
  hooks: '3',
  checkIns: '8',
  notes: '',
});

const typedFrom = ({ unitId, input }: NonNullable<AskFormProps<'question-set'>['ask']>): QuestionsTyped => ({
  unitId,
  unit: input.unit,
  topic: input.topic,
  hooks: numberText(input.hooks),
  checkIns: numberText(input.checkIns),
  notes: input.notes,
});
