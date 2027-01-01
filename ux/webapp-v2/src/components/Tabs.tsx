import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import './Tabs.css';

export type Tab<Value extends string> = { value: Value; label: string; count?: number; panel?: ReactNode };

export type TabsProps<Value extends string> = {
  label: string;
  tabs: readonly Tab<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  // The panel for a tab without its own, such as one list the tabs filter.
  children?: ReactNode;
  // Shown on the tabs' row, after them, such as a search of the list they filter.
  beside?: ReactNode;
  /** Makes every panel as tall as the tallest, so what holds the tabs keeps its size from one to the next. */
  sameHeight?: boolean;
};

export function Tabs<Value extends string>({ label, tabs, value, onValueChange, children, beside, sameHeight = false }: TabsProps<Value>) {
  const list = (
    <BaseTabs.List className="ml-tab-list" aria-label={label} activateOnFocus>
      {tabs.map((tab) => (
        <BaseTabs.Tab key={tab.value} value={tab.value} className="ml-tab">
          {tab.label}
          {tab.count !== undefined && (
            <>
              {' '}
              <span className="ml-tab-count">{tab.count}</span>
            </>
          )}
        </BaseTabs.Tab>
      ))}
    </BaseTabs.List>
  );
  const panels = tabs.map((tab) => (
    <BaseTabs.Panel key={tab.value} value={tab.value} keepMounted={sameHeight} className="ml-tab-panel">
      {tab.panel ?? children}
    </BaseTabs.Panel>
  ));
  return (
    <BaseTabs.Root className="ml-tabs" value={value} onValueChange={(next) => onValueChange(next as Value)}>
      {beside ? (
        <div className="ml-tab-row">
          {list}
          {beside}
        </div>
      ) : (
        list
      )}
      {sameHeight ? <div className="ml-tab-panels">{panels}</div> : panels}
    </BaseTabs.Root>
  );
}
