// Placeholder until T17 builds this screen.
const text = {
  title: 'Início',
  soon: 'Em construção.',
}

export default function Dashboard() {
  return (
    <>
      <h1 className="t-title">{text.title}</h1>
      <p className="t-body tone-neutral">{text.soon}</p>
    </>
  )
}
