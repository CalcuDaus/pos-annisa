async function testSSR() {
  try {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'custom'
    });
    
    // Load module through vite SSR
    const mod = await vite.ssrLoadModule('/src/routes/+page.svelte');
    console.log('Module successfully loaded through Vite SSR!');
  } catch (err) {
    console.error('VITE SSR ERROR STACK:');
    console.error(err);
  }
}

testSSR();
