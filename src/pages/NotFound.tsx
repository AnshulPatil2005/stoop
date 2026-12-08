import { Link } from 'react-router-dom'
import { Page } from '../components/Shell'

export default function NotFound() {
  return (
    <Page narrow>
      <h1>Nothing here</h1>
      <p>
        That page doesn't exist. <Link to="/">Go to the start</Link>.
      </p>
    </Page>
  )
}
