import { Evidence } from '@/components/Evidence'

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Evidence key={id} checkoutId={encodeURIComponent(id)} />
}
