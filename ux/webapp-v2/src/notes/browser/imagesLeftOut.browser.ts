import { expect, test, type Tabs } from '../../storage/browser/fixtures';

async function openNote(tabs: Tabs) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', {
    title: 'Punic Wars',
    content: 'Rome.',
    tags: [],
    topicId: null,
  });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  return tab;
}

// Drops onto the note's text as the browser does, with what a drag from a web page or a folder carries.
async function dropOnNote(tabs: Tabs, { html = '', text = '', image = false }: { html?: string; text?: string; image?: boolean }) {
  const tab = await openNote(tabs);
  const target = tab.page.getByRole('textbox', { name: 'Note' }).getByText('Rome.');
  const box = (await target.boundingBox())!;
  await tab.page.evaluate(
    ({ html, text, image, x, y }) => {
      const data = new DataTransfer();
      if (html) data.setData('text/html', html);
      if (text) data.setData('text/plain', text);
      if (image) data.items.add(new File(['png'], 'map.png', { type: 'image/png' }));
      const event = new DragEvent('drop', {
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'dataTransfer', { value: data });
      document.querySelector('.ProseMirror')!.dispatchEvent(event);
    },
    { html, text, image, x: box.x + box.width, y: box.y + box.height / 2 },
  );
  return tab;
}

test('a dropped image whose plain text is its address says notes cannot hold images', async ({ tabs }) => {
  const tab = await dropOnNote(tabs, {
    html: '<img src="https://example.com/x.png">',
    text: 'https://example.com/x.png',
  });

  await expect(tab.page.getByText('Notes can’t hold images.', { exact: true })).toBeVisible();
});

test('dropped HTML holding text and an image, with no plain text, says only the text went in', async ({ tabs }) => {
  const tab = await dropOnNote(tabs, {
    html: '<p>Hannibal<img src="https://example.com/x.png"></p>',
  });

  await expect(tab.page.getByText('Notes can’t hold images, so only the text was pasted.')).toBeVisible();
});

test('a dropped image file says notes cannot hold images, once', async ({ tabs }) => {
  const tab = await dropOnNote(tabs, { image: true });

  await expect(tab.page.getByText('Notes can’t hold images.', { exact: true })).toBeVisible();
  await tab.page.waitForTimeout(300);
  await expect(tab.page.getByText('Notes can’t hold images.', { exact: true })).toHaveCount(1);
});

test('a pasted image file says notes cannot hold images, once', async ({ tabs }) => {
  const tab = await openNote(tabs);
  await tab.page.getByRole('textbox', { name: 'Note' }).click();

  await tab.page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['png'], 'map.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
    });
    // Firefox leaves out a clipboard given to the event's constructor.
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.querySelector('.ProseMirror')!.dispatchEvent(event);
  });

  await expect(tab.page.getByText('Notes can’t hold images.', { exact: true })).toBeVisible();
  await tab.page.waitForTimeout(300);
  await expect(tab.page.getByText('Notes can’t hold images.', { exact: true })).toHaveCount(1);
});

test('a paste after a drop of images says nothing when it holds no image', async ({ tabs }) => {
  const tab = await dropOnNote(tabs, {
    html: '<p>drop<img src="https://example.com/x.png"></p>',
  });
  await expect(tab.page.getByText('Notes can’t hold images, so only the text was pasted.')).toHaveCount(1);

  await tab.page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'hello');
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
    });
    // Firefox leaves out a clipboard given to the event's constructor.
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.querySelector('.ProseMirror')!.dispatchEvent(event);
  });

  await expect(tab.page.getByRole('textbox', { name: 'Note' })).toContainText('hello');
  await tab.page.waitForTimeout(300);
  await expect(tab.page.getByText('Notes can’t hold images, so only the text was pasted.')).toHaveCount(1);
});

test('a pasted image file with its address puts in the address, and says only the text went in', async ({ tabs }) => {
  const tab = await openNote(tabs);
  await tab.page.getByRole('textbox', { name: 'Note' }).click();

  await tab.page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['png'], 'map.png', { type: 'image/png' }));
    data.setData('text/uri-list', 'https://example.com/x.png');
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
    });
    // Firefox leaves out a clipboard given to the event's constructor.
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.querySelector('.ProseMirror')!.dispatchEvent(event);
  });

  await expect(tab.page.getByText('Notes can’t hold images, so only the text was pasted.')).toBeVisible();
  await expect(tab.page.getByRole('textbox', { name: 'Note' })).toContainText('https://example.com/x.png');
});
