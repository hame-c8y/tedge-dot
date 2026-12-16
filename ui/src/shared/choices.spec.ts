import { Latest, stillListed } from './choices';

describe('Latest', () => {
  it("keeps the later choice's answer, whichever comes first", async () => {
    const choices = new Latest();
    let shown = '';
    const open = async (file: string, answer: Promise<void>) => {
      const latest = choices.next();
      await answer;
      if (latest()) {
        shown = file;
      }
    };
    let slow: () => void = () => undefined;
    const first = open('Filler2', new Promise<void>(resolve => (slow = resolve)));
    await open('Line2', Promise.resolve());
    expect(shown).toBe('Line2');
    slow();
    await first;
    expect(shown).toBe('Line2');
  });

  it('counts each control on its own', () => {
    const files = new Latest();
    const searches = new Latest();
    const file = files.next();
    searches.next();
    expect(file()).toBe(true);
    files.next();
    expect(file()).toBe(false);
  });
});

describe('stillListed', () => {
  const install = { id: '2081708379', name: 'tedge-dot-install-test' };
  const demo = { id: 7081477802, name: 'tedge-dot-opcua-demo' };

  it('drops a pick the search took out of the list', () => {
    expect(stillListed(install, [install, demo])).toBe(install);
    expect(stillListed(install, [demo])).toBeUndefined();
    expect(stillListed(install, [])).toBeUndefined();
    expect(stillListed(undefined, [demo])).toBeUndefined();
  });

  it('knows the pick in a list that was read again', () => {
    expect(stillListed(demo, [{ id: '7081477802' }])).toBe(demo);
  });
});
