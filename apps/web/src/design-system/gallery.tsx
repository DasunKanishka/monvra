import { type ReactNode, useState } from 'react';
import { Badge, BadgeDot } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardButton, CardLink } from '../components/ui/card';
import { AllocationChart, BarChart, LineChart } from '../components/ui/chart';
import { Checkbox, ChoiceGroup, Radio } from '../components/ui/choice';
import { EmptyState } from '../components/ui/empty-state';
import { ErrorState } from '../components/ui/error-state';
import { Icon, iconNames } from '../components/ui/icon';
import { Input } from '../components/ui/input';
import { LoadingState } from '../components/ui/loading-state';
import { Drawer, Modal } from '../components/ui/overlay';
import { Select } from '../components/ui/select';
import { Table, TableCell, TableHeader } from '../components/ui/table';
import { Tabs } from '../components/ui/tabs';
import { Textarea } from '../components/ui/textarea';
import { ToastProvider, useToast } from '../components/ui/toast';
import { ThemeProvider } from '../theme/theme-provider';
import { ThemeToggle } from '../theme/theme-toggle';

const buttons = [
  'primary',
  'secondary',
  'tertiary',
  'success',
  'warning',
  'error',
] as const;

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const sampleFlow = [420, -130, 260, 510, -60, 380].map((value, index) => ({
  label: months[index]!,
  value,
}));
const sampleBalance = Array.from({ length: 12 }, (_, index) => ({
  label: `Week ${index + 1}`,
  value: 1200 + index * 90 + (index % 3) * 140,
}));
const sampleMix = [
  { label: 'Cash', value: 1800 },
  { label: 'Funds', value: 3200 },
  { label: 'Bonds', value: 1400 },
  { label: 'Property', value: 2100 },
  { label: 'Pension', value: 900 },
  { label: 'Gold', value: 300 },
  { label: 'Collectibles', value: 120 },
];
const sampleFormat = (value: number) => `${value.toLocaleString('en')} sample`;
const sampleTick = (value: number) => value.toLocaleString('en');

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-outline-variant pt-gutter-lg">
      <h2 className="font-serif text-headline-lg">{title}</h2>
      <div className="mt-gutter-md flex flex-col gap-gutter-lg">{children}</div>
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-gutter-md">{children}</div>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return (
    <div className="grid items-start gap-gutter-lg md:grid-cols-2">
      {children}
    </div>
  );
}

function Overlays() {
  const [open, setOpen] = useState<'modal' | 'drawer' | null>(null);
  const showToast = useToast();
  const close = () => setOpen(null);
  const actions = (
    <>
      <Button variant="secondary" onClick={close}>
        Cancel
      </Button>
      <Button onClick={close}>Save</Button>
    </>
  );
  return (
    <>
      <Row>
        <Button variant="secondary" onClick={() => setOpen('modal')}>
          Open modal
        </Button>
        <Button variant="secondary" onClick={() => setOpen('drawer')}>
          Open drawer
        </Button>
      </Row>
      <Row>
        <Button variant="secondary" onClick={() => showToast('Link copied')}>
          Show message
        </Button>
        <Button
          variant="secondary"
          onClick={() => showToast('Entry saved', 'success')}
        >
          Show success
        </Button>
        <Button
          variant="secondary"
          onClick={() => showToast('Close to the limit', 'warning')}
        >
          Show warning
        </Button>
        <Button
          variant="secondary"
          onClick={() => showToast('Entry not saved', 'error')}
        >
          Show error
        </Button>
      </Row>
      <Modal
        open={open === 'modal'}
        onClose={close}
        title="Sample modal"
        actions={actions}
      >
        <Input id="modal-name" label="Name in modal" />
      </Modal>
      <Drawer
        open={open === 'drawer'}
        onClose={close}
        title="Sample drawer"
        actions={actions}
      >
        <Input id="drawer-name" label="Name in drawer" />
      </Drawer>
    </>
  );
}

// Loaded by main.tsx in development only. Every figure here is made up.
export function Gallery() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <main className="mx-auto flex max-w-5xl flex-col gap-section p-page">
          <header className="flex flex-wrap items-center justify-between gap-gutter-md">
            <h1 className="font-serif text-display-lg-mobile sm:text-display-lg">
              Design system gallery
            </h1>
            <ThemeToggle />
            <p className="w-full text-body-lg text-on-surface-variant">
              Development only. Every name and figure on this page is a sample.
            </p>
          </header>

          <Section title="Type">
            <p className="font-serif text-display-md">Playfair Display</p>
            <p className="text-body-lg">Inter, for text and figures</p>
            <p className="font-mono text-mono-sm">SAMPLE-0001 LKR</p>
          </Section>

          <Section title="Buttons">
            <Row>
              {buttons.map((variant) => (
                <Button key={variant} variant={variant}>
                  {variant}
                </Button>
              ))}
            </Row>
            <Row>
              {buttons.map((variant) => (
                <Button key={variant} variant={variant} disabled>
                  {variant} off
                </Button>
              ))}
            </Row>
            <Row>
              <Button>
                <Icon name="add" />
                With icon
              </Button>
              <Button variant="icon" aria-label="Filter">
                <Icon name="tune" />
              </Button>
            </Row>
          </Section>

          <Section title="Icons">
            <ul className="grid grid-cols-2 gap-gutter-md sm:grid-cols-4">
              {iconNames.map((name) => (
                <li key={name} className="flex items-center gap-gutter-sm">
                  <Icon name={name} />
                  {name}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Badges">
            <Row>
              <Badge>3</Badge>
              <Badge variant="success">Reconciled</Badge>
              <Badge variant="warning">Near limit</Badge>
              <Badge variant="error">Overspent</Badge>
              <BadgeDot label="New activity" />
            </Row>
          </Section>

          <Section title="Cards">
            <Grid>
              <Card>
                <h3 className="text-title-md">Outlined</h3>
                <p>Holds a summary.</p>
              </Card>
              <Card actions={<Button>Review</Button>}>
                <h3 className="text-title-md">Action</h3>
                <p>Ends with what to do next.</p>
              </Card>
              <CardLink href="#cards">
                <h3 className="text-title-md">Interactive link</h3>
                <p>Goes somewhere.</p>
              </CardLink>
              <CardButton>
                <span className="text-title-md">Interactive button</span>
                <span>Does something.</span>
              </CardButton>
            </Grid>
          </Section>

          <Section title="Form controls">
            <Grid>
              <Input
                id="sample-name"
                label="Text"
                hint="A hint says what to enter."
              />
              <Input
                id="sample-amount"
                label="Text with an error"
                error="Enter an amount."
              />
              <Select id="sample-account" label="Select">
                <option>Sample account</option>
              </Select>
              <Textarea id="sample-note" label="Textarea" />
              <Checkbox id="sample-check" label="Checkbox" defaultChecked />
              <ChoiceGroup legend="Radio">
                <Radio
                  id="sample-first"
                  name="sample-radio"
                  label="First"
                  defaultChecked
                />
                <Radio id="sample-second" name="sample-radio" label="Second" />
              </ChoiceGroup>
            </Grid>
          </Section>

          <Section title="Table">
            <Table label="Sample entries">
              <thead>
                <tr>
                  <TableHeader>Date</TableHeader>
                  <TableHeader>Entry</TableHeader>
                  <TableHeader numeric>Amount</TableHeader>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <TableCell>Day 1</TableCell>
                  <TableCell>Sample groceries</TableCell>
                  <TableCell numeric>−1,111.00</TableCell>
                </tr>
                <tr>
                  <TableCell>Day 2</TableCell>
                  <TableCell>Sample refund</TableCell>
                  <TableCell numeric>88.00</TableCell>
                </tr>
              </tbody>
            </Table>
          </Section>

          <Section title="Tabs">
            <Tabs
              label="Sample period"
              tabs={['Daily', 'Weekly', 'Monthly'].map((label) => ({
                id: label,
                label,
                content: `${label} view`,
              }))}
            />
          </Section>

          <Section title="Overlays and toasts">
            <Overlays />
          </Section>

          <Section title="Charts">
            <Grid>
              <BarChart
                title="Sample net flow"
                points={sampleFlow}
                format={sampleFormat}
                formatTick={sampleTick}
              />
              <LineChart
                title="Sample balance"
                points={sampleBalance}
                format={sampleFormat}
                formatTick={sampleTick}
              />
              <AllocationChart
                title="Sample allocation"
                points={sampleMix}
                format={sampleFormat}
              />
              <BarChart title="Empty chart" points={[]} format={sampleFormat} />
              <LineChart
                title="Unavailable chart"
                points={null}
                format={sampleFormat}
              />
            </Grid>
          </Section>

          <Section title="States">
            <EmptyState
              title="Nothing here yet"
              description="Says what will appear and how to start."
            />
            <ErrorState
              title="Could not load"
              description="Says what happened and what to do."
            />
            <LoadingState label="Loading sample" />
          </Section>
        </main>
      </ToastProvider>
    </ThemeProvider>
  );
}
