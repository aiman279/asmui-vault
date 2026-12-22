import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { EntryProvider } from './ledger/EntrySheet'
import { AccountsPage } from './ledger/pages/AccountsPage'
import { BalanceCheckPage } from './ledger/pages/BalanceCheckPage'
import { DriverPage } from './ledger/pages/DriverPage'
import { HomePage } from './ledger/pages/HomePage'
import { MorePage } from './ledger/pages/MorePage'
import { ReviewPage } from './ledger/pages/ReviewPage'
import { RulesPage } from './ledger/pages/RulesPage'
import { SetupPage } from './ledger/pages/SetupPage'
import { TransactionsPage } from './ledger/pages/TransactionsPage'
import { TravelPage, TripPage } from './ledger/pages/TravelPage'
import { GoalsPage } from './ledger/pages/GoalsPage'
import { InsightsPage } from './ledger/pages/InsightsPage'
import { ImportPage } from './ledger/pages/ImportPage'
import { LockGate } from './ledger/lock'
import { LedgerProvider } from './ledger/useLedger'

export default function App() {
  return (
    <LedgerProvider>
      <LockGate>
      <BrowserRouter>
        <EntryProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="tx" element={<TransactionsPage />} />
              <Route path="driver" element={<DriverPage />} />
              <Route path="more" element={<MorePage />} />
              <Route path="travel" element={<TravelPage />} />
              <Route path="goals" element={<GoalsPage />} />
              <Route path="insights" element={<InsightsPage />} />
              <Route path="import" element={<ImportPage />} />
              <Route path="travel/:id" element={<TripPage />} />
              <Route path="akaun" element={<AccountsPage />} />
              <Route path="semak" element={<ReviewPage />} />
              <Route path="baki" element={<BalanceCheckPage />} />
              <Route path="peraturan" element={<RulesPage />} />
              <Route path="setup" element={<SetupPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </EntryProvider>
      </BrowserRouter>
      </LockGate>
    </LedgerProvider>
  )
}
