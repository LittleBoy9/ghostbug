import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { init, getReports, destroy } from '../../src/index';

function type(el: HTMLElement, keystrokes: number): void {
  for (let i = 0; i < keystrokes; i++) {
    if (el instanceof HTMLInputElement) el.value += 'x';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function fail(message: string): void {
  window.onerror?.(message, 'app.js', 1, 1, new Error(message));
}

describe('Input breadcrumb coalescing', () => {
  let email: HTMLInputElement;
  let name: HTMLInputElement;
  let pay: HTMLButtonElement;

  beforeEach(() => {
    init({
      maxBreadcrumbs: 5,
      collectors: { console: false, network: false, performance: false, memory: false },
    });
    email = document.createElement('input');
    email.id = 'email';
    email.type = 'email';
    name = document.createElement('input');
    name.id = 'name';
    pay = document.createElement('button');
    pay.textContent = 'Pay now';
    document.body.append(email, name, pay);
  });

  afterEach(() => {
    destroy();
    email.remove();
    name.remove();
    pay.remove();
  });

  it('keeps clicks in a small trail when the user types a lot', () => {
    pay.click();
    type(email, 40);
    pay.click();
    fail('after typing');

    const crumbs = getReports()[0].breadcrumbs;
    const inputs = crumbs.filter((c) => c.message.startsWith('Input on'));
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      category: 'interaction',
      message: 'Input on input#email[type="email"]',
      data: { count: 40 },
    });
    expect(crumbs.filter((c) => c.category === 'click')).toHaveLength(2);
    expect(crumbs.map((c) => c.category)).toEqual(['click', 'interaction', 'click', 'error']);
  });

  it('starts a new breadcrumb when another element or event comes in between', () => {
    type(email, 3);
    pay.click();
    type(email, 2);
    type(name, 4);
    fail('interleaved');

    const crumbs = getReports()[0].breadcrumbs;
    expect(crumbs.map((c) => [c.category, c.message, c.data?.count])).toEqual([
      ['interaction', 'Input on input#email[type="email"]', 3],
      ['click', 'Clicked button "Pay now"', undefined],
      ['interaction', 'Input on input#email[type="email"]', 2],
      ['interaction', 'Input on input#name[type="text"]', 4],
      ['error', expect.stringContaining('interleaved'), undefined],
    ]);
  });

  it('does not change breadcrumbs already copied into an earlier report', () => {
    type(email, 2);
    fail('first');
    type(email, 5);
    fail('second');

    const [first, second] = getReports();
    expect(first.breadcrumbs.find((c) => c.category === 'interaction')?.data?.count).toBe(2);
    expect(second.breadcrumbs.filter((c) => c.category === 'interaction')).toHaveLength(2);
  });

  it('never puts a password value in a report', () => {
    const pw = document.createElement('input');
    pw.type = 'password';
    pw.id = 'password';
    document.body.appendChild(pw);
    pw.value = 'hunter2';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    pw.click();
    fail('with password');

    expect(JSON.stringify(getReports())).not.toContain('hunter2');
    pw.remove();
  });
});
