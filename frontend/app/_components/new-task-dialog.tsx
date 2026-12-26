'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, XIcon } from 'lucide-react';
import { api } from '@/lib/api';
import {
  buildCreateTaskBody,
  describeValue,
  suggestFunctionName,
  type ExampleDraft,
  type TaskDraft,
} from '@/lib/task/draft';
import type { Task } from '@/lib/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const MIN_EXAMPLES = 2;
const MAX_EXAMPLES = 10;

const EMPTY_DRAFT: TaskDraft = {
  title: '',
  description: '',
  functionName: '',
  examples: [
    { id: 1, input: '', output: '' },
    { id: 2, input: '', output: '' },
  ],
};

interface ExampleValueInputProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly placeholder: string | undefined;
  readonly onChange: (value: string) => void;
}

function ExampleValueInput({
  id,
  label,
  value,
  placeholder,
  onChange,
}: ExampleValueInputProps): React.ReactElement {
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
        {value.trim() !== '' ? (
          <span id={`${id}-type`} className="text-xs text-muted-foreground">
            {describeValue(value)}
          </span>
        ) : null}
      </div>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-describedby={value.trim() !== '' ? `${id}-type` : undefined}
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export interface NewTaskDialogProps {
  readonly onCreated: (task: Task) => void;
}

export function NewTaskDialog({ onCreated }: NewTaskDialogProps): React.ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TaskDraft>(EMPTY_DRAFT);
  const [isNameEdited, setIsNameEdited] = useState(false);

  const createMutation = useMutation({
    mutationFn: async (value: TaskDraft): Promise<Task> =>
      api.createTask(buildCreateTaskBody(value)),
    onSuccess: async (task) => {
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      onCreated(task);
      setOpen(false);
      setDraft(EMPTY_DRAFT);
      setIsNameEdited(false);
    },
  });

  const canSubmit =
    !createMutation.isPending &&
    draft.title.trim() !== '' &&
    draft.description.trim() !== '' &&
    draft.functionName !== '';

  function updateDraft(changes: Partial<TaskDraft>): void {
    setDraft((current) => ({ ...current, ...changes }));
    createMutation.reset();
  }

  function updateExample(id: number, changes: Partial<ExampleDraft>): void {
    updateDraft({
      examples: draft.examples.map((example) =>
        example.id === id ? { ...example, ...changes } : example,
      ),
    });
  }

  function addExample(): void {
    const nextId = Math.max(...draft.examples.map((example) => example.id)) + 1;
    updateDraft({ examples: [...draft.examples, { id: nextId, input: '', output: '' }] });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (canSubmit) {
      createMutation.mutate(draft);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          createMutation.reset();
          setOpen(true);
        }}
      >
        <PlusIcon aria-hidden="true" />
        New task
      </Button>

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!createMutation.isPending) setOpen(nextOpen);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              Describe one small JavaScript function. Your examples become the tests that decide
              pass or fail.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="min-w-0">
            <fieldset disabled={createMutation.isPending} className="min-w-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="task-title">Title</Label>
                <Input
                  id="task-title"
                  value={draft.title}
                  maxLength={80}
                  placeholder="Reverse words"
                  autoComplete="off"
                  onChange={(event) => {
                    const title = event.target.value;
                    updateDraft(
                      isNameEdited ? { title } : { title, functionName: suggestFunctionName(title) },
                    );
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="task-description">Description</Label>
                <Textarea
                  id="task-description"
                  value={draft.description}
                  maxLength={2000}
                  rows={3}
                  placeholder="Return the words of a sentence in reverse order. Ignore extra spaces."
                  onChange={(event) => updateDraft({ description: event.target.value })}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="task-function-name">Function name</Label>
                <Input
                  id="task-function-name"
                  value={draft.functionName}
                  maxLength={40}
                  placeholder="reverseWords"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono"
                  onChange={(event) => {
                    const functionName = event.target.value.trim();
                    setIsNameEdited(functionName !== '');
                    updateDraft({ functionName });
                  }}
                />
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Examples</p>
                  <p className="text-xs text-muted-foreground">
                    Type plain text, or JSON for other values: 42, true, [1, 2]. Use &quot;42&quot;
                    for text that looks like a number.
                  </p>
                </div>

                {draft.examples.map((example, index) => (
                  <div
                    key={example.id}
                    role="group"
                    aria-label={`Example ${index + 1}`}
                    className="flex items-end gap-2"
                  >
                    <ExampleValueInput
                      id={`example-${example.id}-input`}
                      label="Input"
                      value={example.input}
                      placeholder={index === 0 ? 'hello world' : undefined}
                      onChange={(input) => updateExample(example.id, { input })}
                    />
                    <ExampleValueInput
                      id={`example-${example.id}-output`}
                      label="Output"
                      value={example.output}
                      placeholder={index === 0 ? 'world hello' : undefined}
                      onChange={(output) => updateExample(example.id, { output })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove example ${index + 1}`}
                      disabled={draft.examples.length <= MIN_EXAMPLES}
                      onClick={() =>
                        updateDraft({
                          examples: draft.examples.filter((item) => item.id !== example.id),
                        })
                      }
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </div>
                ))}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={draft.examples.length >= MAX_EXAMPLES}
                  onClick={addExample}
                >
                  <PlusIcon aria-hidden="true" />
                  Add example
                </Button>
              </div>

              {createMutation.isError ? (
                <p role="alert" className="break-words text-sm text-destructive">
                  {createMutation.error.message}
                </p>
              ) : null}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canSubmit}>
                  {createMutation.isPending ? 'Creating...' : 'Create task'}
                </Button>
              </DialogFooter>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
