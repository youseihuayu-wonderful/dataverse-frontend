import { act, renderHook, waitFor } from '@testing-library/react'
import { DatasetCurationStatus } from '@/dataset/domain/models/DatasetCuration'
import { DatasetRepository } from '@/dataset/domain/repositories/DatasetRepository'
import { useLoadDatasetCurationStatus } from '@/sections/dataset/dataset-curation-status/useLoadDatasetCurationStatus'
import {
  DatasetMother,
  DatasetPermissionsMother,
  DatasetVersionMother
} from '@tests/component/dataset/domain/models/DatasetMother'

const currentStatus = {
  label: 'Privacy Review',
  createTime: '2025-01-15 10:30:00.0',
  assigner: '@dataverseAdmin'
}
const allowedLabels = ['Author Contacted', 'Privacy Review']

const draftDataset = (canPublishDataset = true) =>
  DatasetMother.create({
    version: DatasetVersionMother.createDraftAsLatestVersion(),
    permissions: DatasetPermissionsMother.create({ canUpdateDataset: true, canPublishDataset })
  })

describe('useLoadDatasetCurationStatus', () => {
  let datasetRepository: DatasetRepository

  beforeEach(() => {
    datasetRepository = {} as DatasetRepository
    datasetRepository.getCurationStatus = cy.stub().resolves(currentStatus)
    datasetRepository.getAllowedCurationLabels = cy.stub().resolves(allowedLabels)
  })

  it('loads the current status and allowed labels for a curator on a draft', async () => {
    const dataset = draftDataset()

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    await waitFor(() => {
      expect(result.current.canSeeCurationStatus).to.equal(true)
      expect(result.current.canChangeCurationStatus).to.equal(true)
      expect(result.current.currentStatus).to.deep.equal(currentStatus)
      expect(result.current.allowedLabels).to.deep.equal(allowedLabels)
    })
    cy.wrap(datasetRepository.getCurationStatus).should(
      'have.been.calledWith',
      dataset.persistentId
    )
    cy.wrap(datasetRepository.getAllowedCurationLabels).should(
      'have.been.calledWith',
      dataset.persistentId
    )
  })

  it('does not request allowed labels for users who cannot publish', async () => {
    const dataset = draftDataset(false)

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    await waitFor(() => {
      expect(result.current.canSeeCurationStatus).to.equal(true)
      expect(result.current.canChangeCurationStatus).to.equal(false)
      expect(result.current.allowedLabels).to.deep.equal([])
    })
    cy.wrap(datasetRepository.getAllowedCurationLabels).should('not.have.been.called')
  })

  it('shows the backend-authorized status to a read-only draft viewer without allowing changes', async () => {
    const dataset = DatasetMother.create({
      version: DatasetVersionMother.createDraftAsLatestVersion(),
      permissions: DatasetPermissionsMother.createWithNoDatasetPermissions()
    })

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    await waitFor(() => {
      expect(result.current.canSeeCurationStatus).to.equal(true)
      expect(result.current.currentStatus).to.deep.equal(currentStatus)
      expect(result.current.canChangeCurationStatus).to.equal(false)
      expect(result.current.allowedLabels).to.deep.equal([])
    })
    cy.wrap(datasetRepository.getAllowedCurationLabels).should('not.have.been.called')
  })

  for (const canPublishDataset of [true, false]) {
    const permission = canPublishDataset ? 'publishing' : 'editing'
    it(`clears stale status after ${permission} permission is revoked`, async () => {
      const initialDataset = draftDataset(canPublishDataset)
      const readOnlyDataset = DatasetMother.create({
        persistentId: initialDataset.persistentId,
        version: initialDataset.version,
        permissions: DatasetPermissionsMother.createWithNoDatasetPermissions()
      })
      const { result, rerender } = renderHook(
        ({ dataset }) =>
          useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true }),
        { initialProps: { dataset: initialDataset } }
      )

      await waitFor(() => expect(result.current.currentStatus).to.deep.equal(currentStatus))
      datasetRepository.getCurationStatus = cy.stub().rejects(new Error('Forbidden'))

      rerender({ dataset: readOnlyDataset })
      expect(result.current.currentStatus).to.equal(null)
      expect(result.current.canChangeCurationStatus).to.equal(false)

      await act(() => Promise.resolve())
      expect(result.current.canSeeCurationStatus).to.equal(false)
      expect(result.current.currentStatus).to.equal(null)
      expect(result.current.allowedLabels).to.deep.equal([])
    })
  }

  it('hides the status when the user is not allowed to read it', async () => {
    datasetRepository.getCurationStatus = cy.stub().rejects(new Error('Forbidden'))
    datasetRepository.getAllowedCurationLabels = cy.stub().rejects(new Error('Forbidden'))

    const dataset = draftDataset()

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    await waitFor(() => {
      expect(datasetRepository.getCurationStatus).to.have.been.called
    })
    expect(result.current.canSeeCurationStatus).to.equal(false)
    expect(result.current.canChangeCurationStatus).to.equal(false)
    expect(result.current.currentStatus).to.equal(null)
  })

  it('does not request anything for released versions', () => {
    const dataset = DatasetMother.create({
      version: DatasetVersionMother.createReleased(),
      permissions: DatasetPermissionsMother.createWithPublishingDatasetAllowed()
    })

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    expect(result.current.canSeeCurationStatus).to.equal(false)
    cy.wrap(datasetRepository.getCurationStatus).should('not.have.been.called')
  })

  it('does not request anything for anonymous users', () => {
    const dataset = draftDataset()

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: false })
    )

    expect(result.current.canSeeCurationStatus).to.equal(false)
    cy.wrap(datasetRepository.getCurationStatus).should('not.have.been.called')
  })

  it('reloads the current status when refreshed', async () => {
    const dataset = draftDataset()

    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )

    await waitFor(() => {
      expect(result.current.currentStatus).to.deep.equal(currentStatus)
    })

    datasetRepository.getCurationStatus = cy.stub().resolves(null)
    act(() => result.current.refreshCurationStatus())

    await waitFor(() => {
      expect(result.current.currentStatus).to.equal(null)
    })
  })

  it('hides the previous dataset status and choices while the next dataset loads', async () => {
    const datasetA = draftDataset()
    const datasetB = DatasetMother.create({
      persistentId: 'doi:10.5072/FK2/CURATION-B',
      version: datasetA.version,
      permissions: datasetA.permissions
    })
    const nextStatus = { ...currentStatus, label: 'Final Approval' }
    const nextLabels = ['Final Approval']
    const { promise: pendingStatus, resolve: resolveNextStatus } =
      Promise.withResolvers<DatasetCurationStatus | null>()
    datasetRepository.getCurationStatus = cy
      .stub()
      .callsFake((id: string | number) =>
        id === datasetA.persistentId ? Promise.resolve(currentStatus) : pendingStatus
      )
    datasetRepository.getAllowedCurationLabels = cy
      .stub()
      .callsFake((id: string | number) =>
        Promise.resolve(id === datasetA.persistentId ? allowedLabels : nextLabels)
      )
    const { result, rerender } = renderHook(
      ({ dataset }) =>
        useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true }),
      { initialProps: { dataset: datasetA } }
    )

    await waitFor(() => expect(result.current.currentStatus).to.deep.equal(currentStatus))
    rerender({ dataset: datasetB })

    expect(result.current.currentStatus).to.equal(null)
    expect(result.current.allowedLabels).to.deep.equal([])
    expect(result.current.canSeeCurationStatus).to.equal(false)
    expect(result.current.canChangeCurationStatus).to.equal(false)

    await act(async () => {
      resolveNextStatus(nextStatus)
      await pendingStatus
    })
    await waitFor(() => {
      expect(result.current.currentStatus).to.deep.equal(nextStatus)
      expect(result.current.allowedLabels).to.deep.equal(nextLabels)
      expect(result.current.canChangeCurationStatus).to.equal(true)
    })
  })

  it('ignores an old dataset response that arrives after the next dataset has loaded', async () => {
    const datasetA = draftDataset()
    const datasetB = DatasetMother.create({
      persistentId: 'doi:10.5072/FK2/CURATION-B',
      version: datasetA.version,
      permissions: datasetA.permissions
    })
    const nextStatus = { ...currentStatus, label: 'Final Approval' }
    const nextLabels = ['Final Approval']
    const { promise: pendingStatus, resolve: resolveOldStatus } =
      Promise.withResolvers<DatasetCurationStatus | null>()
    datasetRepository.getCurationStatus = cy
      .stub()
      .callsFake((id: string | number) =>
        id === datasetA.persistentId ? pendingStatus : Promise.resolve(nextStatus)
      )
    datasetRepository.getAllowedCurationLabels = cy
      .stub()
      .callsFake((id: string | number) =>
        Promise.resolve(id === datasetA.persistentId ? allowedLabels : nextLabels)
      )
    const { result, rerender } = renderHook(
      ({ dataset }) =>
        useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true }),
      { initialProps: { dataset: datasetA } }
    )

    rerender({ dataset: datasetB })
    await waitFor(() => expect(result.current.currentStatus).to.deep.equal(nextStatus))
    await act(async () => {
      resolveOldStatus(currentStatus)
      await pendingStatus
    })

    expect(result.current.currentStatus).to.deep.equal(nextStatus)
    expect(result.current.allowedLabels).to.deep.equal(nextLabels)
    expect(result.current.canChangeCurationStatus).to.equal(true)
  })

  it('disables status changes until a refresh of the current dataset completes', async () => {
    const dataset = draftDataset()
    const { result } = renderHook(() =>
      useLoadDatasetCurationStatus({ datasetRepository, dataset, isAuthenticated: true })
    )
    await waitFor(() => expect(result.current.canChangeCurationStatus).to.equal(true))

    const { promise: pendingStatus, resolve: resolveRefreshedStatus } =
      Promise.withResolvers<DatasetCurationStatus | null>()
    datasetRepository.getCurationStatus = cy.stub().returns(pendingStatus)
    act(() => result.current.refreshCurationStatus())

    expect(result.current.currentStatus).to.equal(null)
    expect(result.current.canChangeCurationStatus).to.equal(false)

    await act(async () => {
      resolveRefreshedStatus(null)
      await pendingStatus
    })
    await waitFor(() => expect(result.current.canSeeCurationStatus).to.equal(true))
    expect(result.current.currentStatus).to.equal(null)
    expect(result.current.canChangeCurationStatus).to.equal(true)
  })
})
