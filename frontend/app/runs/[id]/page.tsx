import { Suspense, type ReactElement } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { RunView } from './_components/run-view';

async function RunViewLoader(props: {
  readonly params: Promise<{ readonly id: string }>;
}): Promise<ReactElement> {
  const { id } = await props.params;
  return <RunView runId={id} />;
}

export default function RunPage(props: {
  readonly params: Promise<{ readonly id: string }>;
}): ReactElement {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      <RunViewLoader params={props.params} />
    </Suspense>
  );
}
