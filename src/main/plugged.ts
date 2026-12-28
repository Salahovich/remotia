import koffi from 'koffi'

/** The interface every Android phone offers while USB debugging is on: {F72FE0D4-CBCB-407D-8814-9ED673D0DD6B}. */
const ADB_INTERFACE = Buffer.from('d4e02ff7cbcb7d4088149ed673d0dd6b', 'hex')
const PRESENT_ONLY = 0

/** Whether Windows sees such a phone, no matter if adb can talk to it. */
export function phonePluggedCheck(): () => boolean {
  const sizeOf = koffi
    .load('cfgmgr32.dll')
    .func('uint32_t __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32_t *size, const void *kind, const void *device, uint32_t flags)')
  return () => {
    const size = [0]
    // An empty list is one character long.
    return sizeOf(size, ADB_INTERFACE, null, PRESENT_ONLY) === 0 && size[0]! > 1
  }
}
