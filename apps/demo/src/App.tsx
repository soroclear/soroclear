export function App() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1>SoroClear Demo</h1>
      <p>
        Paste the base64 XDR of a <strong>prepared-but-unsigned</strong> Soroban
        transaction and preview what it would do, or try a sample scenario
        built live against Stellar testnet contracts.
      </p>
    </main>
  );
}
