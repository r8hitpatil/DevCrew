import type { ReactElement } from 'react';

export default function HomePage(): ReactElement {
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-medium">DevCrew</h1>
      <p className="text-sm text-muted-foreground">Loading task workspace.</p>
    </div>
  );
}
