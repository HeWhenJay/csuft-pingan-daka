import { beforeEach, describe, expect, it, vi } from 'vitest'

const clientSpies = vi.hoisted(() => ({
  signInWithOpenId: vi.fn(),
  listTask: vi.fn(),
  getTask: vi.fn(),
  getRecordStatus: vi.fn(),
  signRecord: vi.fn(),
}))

const flowSpies = vi.hoisted(() => ({
  getCheckInWindow: vi.fn(),
}))

vi.mock('../api/checkinClient', () => ({
  CheckinClient: vi.fn(function CheckinClient() {
    return clientSpies
  }),
}))

vi.mock('./checkinWindow', () => ({
  getCheckInWindow: flowSpies.getCheckInWindow,
}))

import { runCheckInFlow, runStatusCheck } from './checkinFlow'

const noDelaySettings = {
  minDelayMs: 0,
  maxDelayMs: 0,
  gpsOffsetMax: 0,
}

function createFlowCallbacks() {
  return {
    onLog: vi.fn(),
    onWait: vi.fn(),
    onSignInResult: vi.fn(),
    onTaskInfos: vi.fn(),
    onTaskDetail: vi.fn(),
    onRecordStatus: vi.fn(),
    onSignRecordResult: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
  }
}

describe('frozen check-in flows', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    flowSpies.getCheckInWindow.mockReturnValue({
      kind: 'normal',
      message: 'normal window',
    })
    clientSpies.signInWithOpenId.mockResolvedValue({
      userName: 'test-user',
      schoolName: 'test-school',
      accountNo: '20260001',
    })
    clientSpies.listTask.mockResolvedValue([
      { taskId: 'task-1', taskName: 'dormitory check-in' },
    ])
    clientSpies.getTask.mockResolvedValue({
      taskId: 'task-1',
      taskName: 'dormitory check-in',
      signStartTime: '21:00:00',
      signEndTime: '22:30:00',
      dormitoryRegisterVO: {
        locationLat: '28.0',
        locationLng: '113.0',
        roomId: 'room-1',
      },
    })
    clientSpies.getRecordStatus.mockResolvedValue({
      signStatus: 3,
      signStatusName: 'ready',
      signDate: '2026-07-24',
    })
    clientSpies.signRecord.mockResolvedValue(true)
  })

  it('completes a normal check-in and submits with late signing disabled', async () => {
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).not.toHaveBeenCalled()
    expect(callbacks.onDone).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'success' }),
    )
    expect(callbacks.onSignRecordResult).toHaveBeenCalledWith(true, 'normal')
    expect(clientSpies.signRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task-1',
        roomId: 'room-1',
        allowOutsideTaskTime: false,
      }),
    )
  })

  it('completes a late check-in and permits signing outside the normal window', async () => {
    flowSpies.getCheckInWindow.mockReturnValue({
      kind: 'late',
      message: 'late window',
    })
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onDone).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'late_success' }),
    )
    expect(callbacks.onSignRecordResult).toHaveBeenCalledWith(true, 'late')
    expect(clientSpies.signRecord).toHaveBeenCalledWith(
      expect.objectContaining({ allowOutsideTaskTime: true }),
    )
  })

  it('recognizes an already-signed account and skips signRecord', async () => {
    clientSpies.getRecordStatus.mockResolvedValue({
      signStatus: 0,
      signStatusName: 'already signed',
      signDate: '2026-07-24',
      signTime: '21:15:00',
    })
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'already_signed',
        signTime: '21:15:00',
      }),
    )
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
    expect(callbacks.onSignRecordResult).not.toHaveBeenCalled()
  })

  it('returns no_task without fetching task detail or submitting', async () => {
    clientSpies.listTask.mockResolvedValue([])
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onDone).not.toHaveBeenCalled()
    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'no_task' }),
    )
    expect(clientSpies.getTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('rejects a closed time window before login or any submission', async () => {
    flowSpies.getCheckInWindow.mockReturnValue({
      kind: 'closed',
      message: 'closed window',
    })
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'time_invalid' }),
    )
    expect(clientSpies.signInWithOpenId).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports cancellation before any client request and never submits', async () => {
    const controller = new AbortController()
    controller.abort()
    const callbacks = createFlowCallbacks()

    await runCheckInFlow(
      'test-open-id',
      callbacks,
      noDelaySettings,
      controller.signal,
    )

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'cancelled' }),
    )
    expect(clientSpies.signInWithOpenId).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports a login error without continuing to task or signRecord calls', async () => {
    clientSpies.signInWithOpenId.mockRejectedValue(new Error('login failed'))
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    )
    expect(clientSpies.listTask).not.toHaveBeenCalled()
    expect(clientSpies.getTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports a task-list error without fetching detail or submitting', async () => {
    clientSpies.listTask.mockRejectedValue(new Error('task list failed'))
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    )
    expect(clientSpies.getTask).not.toHaveBeenCalled()
    expect(clientSpies.getRecordStatus).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports a task-detail error without checking record status or submitting', async () => {
    clientSpies.getTask.mockRejectedValue(new Error('task detail failed'))
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    )
    expect(clientSpies.getRecordStatus).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports a record-status error without submitting', async () => {
    clientSpies.getRecordStatus.mockRejectedValue(new Error('record status failed'))
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    )
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('reports a signRecord error after a ready check and does not emit success', async () => {
    clientSpies.signRecord.mockRejectedValue(new Error('submission failed'))
    const callbacks = createFlowCallbacks()

    await runCheckInFlow('test-open-id', callbacks, noDelaySettings)

    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    )
    expect(callbacks.onDone).not.toHaveBeenCalled()
    expect(callbacks.onSignRecordResult).not.toHaveBeenCalled()
  })

  it('checks login, task and record status without ever submitting signRecord', async () => {
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onError).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        loggedIn: true,
        recordStatus: expect.objectContaining({ signStatus: 3 }),
      }),
    )
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('returns a completed status check with an empty task list and no submission', async () => {
    clientSpies.listTask.mockResolvedValue([])
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onError).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        loggedIn: true,
        taskInfos: [],
      }),
    )
    expect(clientSpies.getTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('stops a status check when login fails', async () => {
    clientSpies.signInWithOpenId.mockRejectedValue(new Error('login failed'))
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.listTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('stops a status check when task-list retrieval fails', async () => {
    clientSpies.listTask.mockRejectedValue(new Error('task list failed'))
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.getTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('stops a status check when task-detail retrieval fails', async () => {
    clientSpies.getTask.mockRejectedValue(new Error('task detail failed'))
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.getRecordStatus).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('stops a status check when record-status retrieval fails', async () => {
    clientSpies.getRecordStatus.mockRejectedValue(new Error('record status failed'))
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck('test-open-id', {
      onLog: vi.fn(),
      onDone,
      onError,
    })

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('cancels a status check after login before requesting the task list', async () => {
    const controller = new AbortController()
    clientSpies.signInWithOpenId.mockImplementation(async () => {
      controller.abort()
      return {
        userName: 'test-user',
        schoolName: 'test-school',
        accountNo: '20260001',
      }
    })
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck(
      'test-open-id',
      { onLog: vi.fn(), onDone, onError },
      controller.signal,
    )

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.listTask).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })

  it('cancels a status check after task detail before requesting record status', async () => {
    const controller = new AbortController()
    clientSpies.getTask.mockImplementation(async () => {
      controller.abort()
      return {
        taskId: 'task-1',
        taskName: 'dormitory check-in',
        signStartTime: '21:00:00',
        signEndTime: '22:30:00',
        dormitoryRegisterVO: {
          locationLat: '28.0',
          locationLng: '113.0',
          roomId: 'room-1',
        },
      }
    })
    const onDone = vi.fn()
    const onError = vi.fn()

    await runStatusCheck(
      'test-open-id',
      { onLog: vi.fn(), onDone, onError },
      controller.signal,
    )

    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(clientSpies.getRecordStatus).not.toHaveBeenCalled()
    expect(clientSpies.signRecord).not.toHaveBeenCalled()
  })
})
