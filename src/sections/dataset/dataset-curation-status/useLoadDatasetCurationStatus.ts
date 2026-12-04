import { useCallback, useEffect, useState } from 'react'
import { Dataset, DatasetPublishingStatus } from '@/dataset/domain/models/Dataset'
import { DatasetCurationStatus } from '@/dataset/domain/models/DatasetCuration'
import { DatasetRepository } from '@/dataset/domain/repositories/DatasetRepository'
import { getDatasetCurationStatus } from '@/dataset/domain/useCases/getDatasetCurationStatus'
import { getAllowedDatasetCurationLabels } from '@/dataset/domain/useCases/getAllowedDatasetCurationLabels'
import { DatasetCurationStatusContextProps } from './DatasetCurationStatusContext'

interface UseLoadDatasetCurationStatusProps {
  datasetRepository: DatasetRepository
  dataset: Dataset | undefined
  isAuthenticated: boolean
}

interface LoadedCurationStatus {
  datasetId: string
  canPublishDataset: boolean
  canUpdateDataset: boolean
  refreshKey: number
  currentStatus: DatasetCurationStatus | null
  allowedLabels: string[]
  canSeeCurationStatus: boolean
}

const EMPTY_LABELS: string[] = []

export const useLoadDatasetCurationStatus = ({
  datasetRepository,
  dataset,
  isAuthenticated
}: UseLoadDatasetCurationStatusProps): DatasetCurationStatusContextProps => {
  const [loadedStatus, setLoadedStatus] = useState<LoadedCurationStatus | null>(null)
  const [refreshKey, setRefreshKey] = useState<number>(0)

  const datasetId = dataset?.persistentId
  const canPublishDataset = dataset?.permissions.canPublishDataset ?? false
  const canUpdateDataset = dataset?.permissions.canUpdateDataset ?? false
  const isEligible =
    isAuthenticated &&
    dataset !== undefined &&
    dataset.version.isLatest &&
    dataset.version.publishingStatus === DatasetPublishingStatus.DRAFT

  useEffect(() => {
    let isCancelled = false

    setLoadedStatus(null)
    if (!isEligible || !datasetId) return

    const loadCurationStatus = async () => {
      const [statusResult, labelsResult] = await Promise.allSettled([
        getDatasetCurationStatus(datasetRepository, datasetId),
        canPublishDataset
          ? getAllowedDatasetCurationLabels(datasetRepository, datasetId)
          : Promise.resolve(EMPTY_LABELS)
      ])

      if (isCancelled) return

      setLoadedStatus({
        datasetId,
        canPublishDataset,
        canUpdateDataset,
        refreshKey,
        canSeeCurationStatus: statusResult.status === 'fulfilled',
        currentStatus: statusResult.status === 'fulfilled' ? statusResult.value : null,
        allowedLabels: labelsResult.status === 'fulfilled' ? labelsResult.value : EMPTY_LABELS
      })
    }

    void loadCurationStatus()

    return () => {
      isCancelled = true
    }
  }, [datasetRepository, datasetId, isEligible, canPublishDataset, canUpdateDataset, refreshKey])

  const refreshCurationStatus = useCallback(() => setRefreshKey((key) => key + 1), [])

  const currentState =
    loadedStatus &&
    isEligible &&
    loadedStatus.datasetId === datasetId &&
    loadedStatus.canPublishDataset === canPublishDataset &&
    loadedStatus.canUpdateDataset === canUpdateDataset &&
    loadedStatus.refreshKey === refreshKey
      ? loadedStatus
      : null
  const allowedLabels = currentState?.allowedLabels ?? EMPTY_LABELS
  const canSeeCurationStatus = currentState?.canSeeCurationStatus ?? false

  return {
    currentStatus: currentState?.currentStatus ?? null,
    allowedLabels,
    canSeeCurationStatus,
    canChangeCurationStatus: canSeeCurationStatus && canPublishDataset && allowedLabels.length > 0,
    refreshCurationStatus
  }
}
