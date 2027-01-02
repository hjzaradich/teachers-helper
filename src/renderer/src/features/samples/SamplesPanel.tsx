import { useRef, useState } from 'react';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { AddSample } from './AddSample';
import { openButtonId, SampleCard } from './SampleCard';
import { SampleViewer } from './SampleViewer';
import './style.css';

/** The work samples of one student, on their page. */
export function SamplesPanel({ studentId }: { studentId: string }) {
  const { data: samples, error: notRead } = useQuery('samples:list', { studentId }, ['sample']);
  const student = useQuery('students:get', { id: studentId }, ['student', 'enrolment', 'class']);
  const assignments = useQuery('assignments:list', undefined, ['assignment', 'assignment_class', 'class']);
  const { error, run } = useAction();
  const [deleted, setDeleted] = useState(false);
  const [viewedId, setViewedId] = useState<string | null>(null);
  const viewed = samples?.find(({ id }) => id === viewedId);
  const attachButton = useRef<HTMLInputElement>(null);

  const classIds = new Set(student.data?.classes.map(({ id }) => id));
  const labels = distinctLabels((assignments.data ?? []).map(({ title }) => title));
  const all = assignments.data?.map(({ id, classes }, index) => ({
    id,
    label: labels[index],
    theirs: classes.some((each) => classIds.has(each.id)),
  }));

  const remove = (id: string) =>
    void run(async () => {
      setDeleted(false);
      try {
        await invoke('samples:delete', { id });
        setDeleted(true);
      } finally {
        // The button she pressed is gone. Not if she has gone on to something else meanwhile.
        if (document.activeElement === document.body) attachButton.current?.focus();
      }
    });

  return (
    <section className="panel">
      <h2>Work samples</h2>
      <AddSample studentId={studentId} button={attachButton} />
      <p className="samples-status" role="status">
        {deleted && 'Work sample deleted.'}
      </p>
      <ErrorText text={error ?? notRead ?? assignments.error} />
      {samples && samples.length > 0 && (
        <ul className="samples-list" aria-label="Work samples">
          {samples.map((sample) => (
            <SampleCard
              key={sample.id}
              sample={sample}
              // The one it has stays to be chosen, also when the student has left that class.
              assignments={student.data && all?.filter(({ id, theirs }) => theirs || id === sample.assignmentId)}
              onOpen={() => setViewedId(sample.id)}
              onDelete={() => remove(sample.id)}
            />
          ))}
        </ul>
      )}
      {samples && viewed && (
        <SampleViewer
          samples={samples}
          sample={viewed}
          practice={student.data?.practice ?? false}
          onShow={setViewedId}
          onClose={() => {
            setViewedId(null);
            document.getElementById(openButtonId(viewed.id))?.focus();
          }}
        />
      )}
    </section>
  );
}
