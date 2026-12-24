import numpy as np
from . import pytcim
from enum import IntEnum
from typing import List, Union
import warnings
import functools

def deprecated(reason=""):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            warnings.warn(
                f"{func.__name__}() deprecated: {reason}",
                DeprecationWarning,
                stacklevel=2
            )
            return func(*args, **kwargs)
        wrapper.__doc__ = f"**Deprecated**: {reason}"
        return wrapper
    return decorator

DataFmt = pytcim.DataFmt
DataType = pytcim.DataType
Status = pytcim.Status
YUV444SP_MAP = {
    DataFmt.YUV420SP : 1.5,
    DataFmt.YUV422SP : 2,
    DataFmt.YUV444SP : 3
}

class FatalError(RuntimeError):
    def __init__(self, message, detail=None):
        super().__init__(message)
        self.detail = detail

def get_version():
    """
    Gets the version and release date of the TCIM library.

    Returns
    -------
    version : str
        The version and release date of TCIM library. The version of TCIM
        library is composed of major, minor and patch.
        For instance, major = 2, minor = 0, patch = 0, and release date is
        Nov 11 2024, this API returns: ``2.0.0 Nov 11 2024``.
    """
    return pytcim.get_version()

def get_supported_backend():
    """
    Retrieves the list of backend names supported by the current Houmo device.

    Returns
    -------
    backend_name_list : [ str ]
         The supported list of backend names.
    """
    return pytcim.get_supported_backend()

def get_device_num(backend_name=""):
    """
    Retrieves the number of Houmo devices with the specified backend name.

    Parameters
    -------------
    backend_name : str
         The name of the backend. You can get the backend name via
         :py:func:`get_supported_backend`. If set the value to ``""``,
         the default backend is used for query.

    Returns
    -------
    device_num : int
         The number of Houmo devices with the backend name.
    """
    return pytcim.get_device_num(backend_name)

class DevManager(object):
    """
    Describes the device set on which the target model runs.
    For multi-device models, initialization must be performed using DevManager.

    The DevManager class provides device management functionalities,
    including creating device manager instances and retrieving the number of devices.
    During initialization, it checks the status of the device manager,
    and if initialization fails, an exception will be raised.
    """

    def __init__(self, devices : Union[List[int], int], backend_name = ""):
        """
        Initializes a DevManager instance.

        :param devices: Device ID or a list of device IDs.
                        Can be a single device ID (int) or a list of device IDs (List[int]).
        :param backend_name: The backend name, default is an empty string.
        :raises RuntimeError: If the device manager fails to initialize,
                              a runtime error is raised.
        """
        self._object = pytcim.DevManager.create(devices, backend_name)
        status = self._object.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"create DevManager error {status}")

    """
        Retrieves the number of devices currently managed.

        :return: The number of devices.
    """
    @property
    def dev_count(self):
        """
        Retrieve the number of available devices.

        Returns
        -------
        int
            The total number of detected devices.
        """
        return self._object.dev_count

    def verify(self):
        """
        Verify the accuracy of the device id.

        Raises
        --------
        RuntimeError
            If the YUV device verification fails.

        """
        status = self._object.verify()
        if status != pytcim.OK:
            raise RuntimeError(f"DevManager verify error: {status}")
        return True




class WeightManager(object):
    """
    Represents weight manager reference for Module. This is a wrapper of
    WeightManager used for passing objects without any substantive methods.

    For large language models, like Qwen, if each weight within
    the models is allocated a block of device memory to store the weight
    values, it may lead to substantial memory consumption. To save
    device memory, modules can share their weight memory with a weight
    manager when performing multi-tasks within a module, or across
    multi-modules with the same weight values on the same Houmo device.

    **Notes**

    When creating a weight manager object, the actual weight manager is not
    instantiated immediately. This object is initialized only when
    :py:func:`tcim_lite.runtime.Module.load` or :py:func:`tcim_lite.runtime.load`
    is called with the provided :py:class:`Option` object, which contains
    the :py:class:`WeightManager`. This deferred instantiation allows for
    more efficient resource allocation during the model loading process.

    Examples
    --------

    The following example shows how to create a weight manager and load
    models with the same weight manager:

    .. code-block:: python

        import tcim_lite as tcim

        # Create an option with weight manager
        weight_manager = tcim.runtime.WeightManager(0)
        # Create a Option object to set configurations for loading models
        option = tcim.runtime.Option(weight_manager)
        # Load models with the same option
        module_1 = tcim.runtime.load("model_name.hmm", option=option)
        module_2 = tcim.runtime.load("model_name.hmm", option=option)
    """

    def __init__(self, device : Union[DevManager, int] = 0):
        """
        Constructor for the :py:class:`WeightManager` class.

        Parameters
        -------------
        device : int or DevManager
            int: The logical ID of the Houmo device on which the weight is stored.
            DevManager: The selected device logic id and backends
        """
        if type(device) == DevManager:
            self._object = pytcim.WeightManager.create_weight_manager(device._object)
        else:
            self._object = pytcim.WeightManager.create_weight_manager(device)


class Option(object):
    """
    Static configuration options for loading models.
    """
    def __init__(self, option : [WeightManager, DevManager, int] = 0):
        """
        Constructor for the Option class.

        Parameters
        -------------
        option : int or WeightManager
            Initialization options:

            - The logical ID of the Houmo device used for loading and inferring a
              model. The device 0 is used by default.
            - The :py:class:`WeightManager` object to manage the shared weight memory.
        """
        if type(option) in (WeightManager, DevManager):
            self._option = pytcim.Option(option._object)
        elif type(option) == int:
            self._option = pytcim.Option(option)
        else:
            raise RuntimeError(f"Option init error: type {type(option)} not supported.")

    def set_dummy_tensors(self, names):
        """
        Sets a list of tensor names of a model.

        By default, memory for input and output tensors is allocated
        during model loading. If this method is called, the memory
        is not allocated for these tensors when loading a model.

        **Note**

        This function is used in scenarios where multiple models
        are inferred sequentially, with the output of one model as
        the input of another model. It optimizes memory usage by
        avoiding unnecessary memory allocation.

        The memory for input and output tensors must be allocated
        before model inference. You can call
        :py:func:`tcim_lite.runtime.Module.get_output`
        and :py:func:`tcim_lite.runtime.Module.set_input` to set
        the output of one model as input of another model.

        Parameters
        -------------
        names : list(str)
            Name list of the dummy tensors.


        Examples
        --------

        .. code-block:: python

            import tcim_lite as tcim

            # Create a weight manager
            weight_manager = tcim.runtime.WeightManager(0)
            # Create an Option object to set configurations for models
            option1 = tcim.runtime.Option(weight_manager)
            option2 = tcim.runtime.Option(weight_manager)
            # Set dummy sensor names
            dummy_tensor_names = [f'model_layers_{i}_self_attn_kcache_input' for i in range(nblocks)]
            option2.set_dummy_tensors(dummy_tensor_names)
            # Load Qwen models
            self.prefill_part1_model = tcim.runtime.load("qwen2_prefill_part1.hmm", option = option1)
            self.decode_part1_model = tcim.runtime.load("qwen2_decode_part1.hmm", option = option2)
            # Get the output of prefill_part1_model
            kcache = self.prefill_part1_model.get_input(f'model_layers_{i}_self_attn_kcache_input')
            # Set the output of prefill_part1_model as input of decode_part1_model
            self.decode_part1_model.set_input(f'model_layers_{i}_self_attn_kcache_input', kcache)
        """
        self._option.set_dummy_tensors(names)

    def enable_profile(self, size = 1 << 25):
        """
        Enable profiling mode. The profile information will be used as additional output.
        **Internal use only.**

        Parameters
        -------------
        size : int
            Size of the profile memory.
        """
        self._option.enable_profile(size)

    def enable_io_lazy_mode(self, enable = True):
        """
        Controls when input and output buffers used during inference are allocated
        on the host.

        When enabled, input and output buffers are allocated only when they are
        accessed for the first time. This avoids allocating buffers for unused
        execution paths and reduces overall runtime memory usage. The first access
        to a buffer may incur additional allocation overhead.

        Parameters
        -------------
        enable : bool, optional
            Specifies when buffers used to store input and output data are allocated.

            - ``True`` (default): Allocate buffers on first access.
            - ``False``: Allocate all buffers during model initialization.

        Returns
        -------
        Option
            Returns the Option instance for method chaining.
        """
        self._option.enable_io_lazy_mode(enable)

    def enable_host_lazy_loading(self, enable = False):
        """
        Controls lazy buffer allocation strategy during model loading phase.

        When enabled, buffer allocation and initialization on the host are
        deferred until they are actually needed. This strategy reduces the
        peak host memory footprint during model loading via ``load_from_file``
        and ``load_model``. This is beneficial for memory-constrained environments.
        The trade-off is increased model loading latency due to on-demand buffer
        initialization.

        When disabled (default), all buffers are pre-allocated and initialized during
        model loading, resulting in faster model load completion but higher memory usage.

        Parameters
        -------------
        enable : bool, optional
            Specifies the buffer allocation strategy for model loading.

            - ``True``: Save host memory by deferring buffer allocation and initialization.
            - ``False`` (default): Speed up model loading (more memory).

        Returns
        -------
        Option
            Returns the Option instance for method chaining.
        """
        self._option.enable_host_lazy_loading(enable)

    def set_model_offset(self, offset, size):
        """
        Sets the byte offset and size of the model data within the file or buffer.

        This method is used when the model data does not start at the beginning of
        the file or memory buffer. It allows loading models that are embedded within
        larger files or combined with other data, such as packaged metadata or
        multiple concatenated models.

        **Notes**

        - The model data is read from the byte range ``[offset, offset + size)``.
        - The ``offset`` value must satisfy the alignment requirements of the model
          format.
        - The ``size`` value must exactly match the size of the model data.
        - The underlying file or buffer must be large enough to contain the
          specified range.
        - This setting may affect file I/O performance depending on the storage
          medium.
        - This option must be set before invoking model loading APIs.


        **Example**

        Load a model that starts at 1024 bytes into the file, with a total size of
        50 MB:

        .. code-block:: python

            option.set_model_offset(1024, 50 * 1024 * 1024)

        Load a model from the beginning of the file (default behavior):

        .. code-block:: python

            option.set_model_offset(0, file_size)


        Parameters
        -------------
        offset : int
            The starting byte offset of the model data within the file or buffer.
        size : int
            The size, in bytes, of the model data to be loaded from the specified offset.

        Returns
        -------
        Option
            Returns the Option instance for method chaining.
        """
        self._option.set_model_offset(offset, size)

class RunOption(object):
    """
    Dynamic options when the module run. **Internal use only.**
    """

    def __init__(self, rounds: int = 1):
        """
        Constructor for the RunOption class. **Internal use only.**

        Parameters
        -------------
        rounds : int
            The number of inner loop iterations within the kernel.
        """
        self._object = pytcim.RunOption()
        self._object.rounds = rounds

    @property
    def rounds(self) -> int:
        """
        Get the rounds option. **Internal use only.**
        The maximum value is 32767.

        Returns
        -------------
        rounds : int
            The number of inner loop iterations within the kernel.
        """
        return self._object.rounds

    @property
    def core_mask(self) -> int:
        """
        Get the core_mask option. **Internal use only.**

        The core_mask uses binary format where bit i represents core i:
        core0=0x1, core1=0x2, core2=0x4, core3=0x8.
        For example, core0+core1 = 0x3. Value 0 means no mask.

        Returns
        -------------
        core_mask : int
            The mask of the kernels that can be used for model inference.
        """
        return self._object.core_mask

    def set_rounds(self, rounds: int):
        """
        Set the rounds option. **Internal use only.**

        Returns
        -------------
        rounds : int
            The number of inner loop iterations within the kernel.
        """
        self._object.rounds = rounds
        return self

    def set_core_mask(self, core_mask: int):
        """
        Set the core_mask option. **Internal use only.**

        The core_mask uses binary format where bit i represents core i:
        core0=0x1, core1=0x2, core2=0x4, core3=0x8.
        For example, core0+core1 = 0x3. Value 0 means no mask.

        Parameters
        -------------
        core_mask : int
            The mask of the kernels that can be used for model inference.
        """
        self._object.core_mask = core_mask
        return self


class Device(IntEnum):
    """
    The device type where the data is stored.

    Members:

    **CPU**

       The data is stored on host CPU.

    **HDPL**

       The data is stored on Houmo device.

    **COMPND**

       The data is stored on composite device (multi-device). For multi-device models.
    """

    CPU = pytcim.CPU
    HDPL = pytcim.HDPL
    COMPND = pytcim.COMPND


class TensorInfo(object):
    """
    Represents information about a tensor, including its shape, data type,
    memory layout, and other relevant attributes.
    This class provides methods to retrieve tensor information.

    Attributes
    ----------
    tcim_numpy_map : dict
        The supported data types of the tensor in the current
        :py:class:`TensorInfo` object.

        - pytcim.INT8: np.int8
        - pytcim.UINT8: np.uint8
        - pytcim.INT16: np.int16
        - pytcim.UINT16: np.uint16
        - pytcim.INT32: np.int32
        - pytcim.UINT32: np.uint32
        - pytcim.FLOAT16: np.float16
        - pytcim.FLOAT32: np.float32

    numpy_tcim_map : dict
        The supported target data types that the tensor of the current
        :py:class:`TensorInfo` object can be converted to.

        - np.int8: pytcim.INT8
        - np.uint8: pytcim.UINT8
        - np.int16: pytcim.INT16
        - np.uint16: pytcim.UINT16
        - np.int32: pytcim.INT32
        - np.uint32: pytcim.UINT32
        - np.float16: pytcim.FLOAT16
        - np.float32: pytcim.FLOAT32
    """

    tcim_numpy_map = {
        pytcim.INT8 : np.int8,
        pytcim.UINT8 : np.uint8,
        pytcim.INT16 : np.int16,
        pytcim.UINT16 : np.uint16,
        pytcim.INT32 : np.int32,
        pytcim.UINT32 : np.uint32,
        pytcim.FLOAT16 : np.float16,
        pytcim.FLOAT32 : np.float32,
    }

    numpy_tcim_map = {
        np.int8 : pytcim.INT8,
        np.uint8 : pytcim.UINT8,
        np.int16 : pytcim.INT16,
        np.uint16 : pytcim.UINT16,
        np.int32 : pytcim.INT32,
        np.uint32 : pytcim.UINT32,
        np.float16 : pytcim.FLOAT16,
        np.float32 : pytcim.FLOAT32,
    }

    def __init__(self, info: pytcim.TensorInfo = None):
        """
        Constructor for the TensorInfo class.
        """
        self._info = info

    def ascontiguous(self):
        """
        Creates a :py:class:`TensorInfo` object with updated memory
        layout information to contiguous for the tensor.

        This function generates a new :py:class:`TensorInfo` object
        based on the current :py:class:`TensorInfo` object, updating
        the memory layout information to indicate that the tensor is
        stored contiguously without strides. This is typically used
        for tensor stored on host.

        Returns
        -------
        tensor_info : TensorInfo
            Returns a new TensorInfo object with updated memory layout
            information set to contiguous.
        """
        return TensorInfo(info = self._info.ascontiguous())

    def astype(self, dtype):
        """
        Updates the data type of the tensor in the current
        :py:class:`TensorInfo` object.

        Parameters
        -------------
        dtype : numpy.dtype
            The new data type defined in
            :attr:`tcim_lite_runtime.TensorInfo.numpy_tcim_map`.

        Returns
        -------
        tensor_info : TensorInfo
            The objects of the specified data type.
        """
        return TensorInfo(self._info.astype(self.numpy_tcim_map[dtype]))

    def is_contiguous(self):
        """
        Checks if the tensor data associated with the current
        :py:class:`TensorInfo` has a contiguous memory layout.

        Returns
        -------
        is_contiguous : bool
             Returns ``true`` if the tensor has a contiguous memory layout.
        """
        return self._info.is_contiguous()

    @staticmethod
    def create_nd(shape : List[int], dtype : Union[DataType, type] = np.uint8, stride : List[int] = []):
        """
        Creates a :py:class:`TensorInfo` object for a non-image (ND) tensor with the specified shape,
        data type, and stride.

        Parameters
        -------------
        shape : List[int]
            A list specifying the size of each dimension of the tensor.
        dtype : Union[DataType, type], optional
            The data type of the tensor. Defaults to ``np.uint8``.
            If a Python type, such as ``np.float32`` is provided, it will be mapped to the corresponding
            internal `DataType` using ``TensorInfo.numpy_tcim_map``. See :py:class:`TensorInfo` for
            details.
        stride : List[int], optional
            The list specifying the stride for each dimension. The stride
            defines the memory layout and the number of bytes to move between adjacent elements along
            each dimension. Defaults to an empty list, indicating a contiguous memory layout.

        Returns
        -------
        tensor_info : TensorInfo
            An object representing information about a multi-dimensional non-image tensor.

        Raises
        -------
        RuntimeError
            If the provided ``dtype`` is not supported or if the tensor creation fails.
        """
        if not isinstance(dtype, DataType):
            if not dtype in TensorInfo.numpy_tcim_map.keys():
                raise RuntimeError(f"Not support dtype : {dtype}")
            dtype = TensorInfo.numpy_tcim_map[dtype]
        #python now only support contiguous tensor
        info = pytcim.TensorInfo.create_nd(shape, dtype, stride, 0)
        status = info.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Create TensorInfo error {status}")
        return TensorInfo(info)

    @staticmethod
    def create_yuv(w : int, h : int, format : DataFmt, batch:int= 1):
        """
        Creates a :py:class:`TensorInfo` object for a YUV image with the specified batch size,
        width, height, and format.

        Parameters
        -------------
        w : int
            The width of each YUV image.
        h : int
            The height of each YUV image.
        format : DataFmt
            The format of the YUV image, defined in :ref:`DataFmt`.
        batch : int, optional
            The number of YUV images in the batch. Defaults to ``1``.

        Returns
        -------
        tensor_info : TensorInfo
            An object representing the information about a tensor that contains a batch of YUV images.

        Raises
        --------
        RuntimeError
            If the YUV tensor creation fails.
        """
        info = pytcim.TensorInfo.create_yuv(batch, w, h, format)
        status = info.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Create TensorInfo error {status}")
        return TensorInfo(info)

    @staticmethod
    def merge_yuv(y, uv):
        """
        Creates a :py:class:`TensorInfo` object for a merged YUV tensor with the
        given tensor information of Y tensor (Y component) and UV tensor (UV component).

        This function combines the information of Y and UV tensors into a single
        :py:class:`TensorInfo` object that represents the information of a complete YUV
        image. Use this function when you have separate Y and UV tensors, and need to create
        a :py:class:`TensorInfo` object for a single merged YUV tensor.

        Parameters
        -------------
        y : TensorInfo
            The :py:class:`TensorInfo` object for the Y tensor, representing
            the Y component of the YUV image.
        uv : TensorInfo
            The :py:class:`TensorInfo` object for the UV tensor, representing
            the UV component of the YUV image.

        Returns
        -------
        tensor_info : TensorInfo
            An object representing the information the merged YUV tensor.

        Raises
        ---------
        RuntimeError
            If the YUV tensor merging fails.
        """
        info = pytcim.TensorInfo.merge_yuv(y._info, uv._info)
        status = info.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Create TensorInfo error {status}")
        return TensorInfo(info)

    @property
    def dtype(self):
        """
        Retrieves the data type of the tensor associated with the current
        :py:class:`TensorInfo` object.
        This method returns the data type defined in
        :attr:`tcim_lite_runtime.TensorInfo.tcim_numpy_map`.

        Returns
        -------
        dtype : pytcim.DataType
            The data type of the tensor.
        """
        return self.tcim_numpy_map[self._info.dtype]

    @property
    def shape(self):
        """
        Retrieves the shape of the tensor associated with the current
        :py:class:`TensorInfo` object.

        Returns
        -------
        shape : Numpy.shape
            The shape of the tensor.
        """
        return self._info.shape

    @property
    def stride(self):
        """
        Retrieves the stride of the tensor associated with the current
        :py:class:`TensorInfo` object. The stride represents the number
        of bytes to be skipped in memory to move from one element to
        another along each dimension.

        Returns
        -------
        stride : tuple of int
            The stride of the tensor.
        """
        return self._info.stride

    @property
    def format(self):
        """
        Retrieves the data format of the tensor associated with the current
        :py:class:`TensorInfo` object.

        Returns
        -------
        format : pytcim.Format
            The data format of the tensor.
        """
        return self._info.format

    @property
    def mem_size(self):
        """
        Retrieves the memory size (in bytes) allocated for the tensor associated with
        the current :py:class:`TensorInfo` object.

        **Note**

        - To retrieve the actual size of tensor, call
          :py:func:`tcim_lite.runtime.TensorInfo.size`.
        - For tensors stored on Houmo device, the returned memory size may be equal
          to or larger than the actual size of the tensor due to alignment
          requirements on Houmo device memory.
        - Only for the contiguous tensor, :py:func:`tcim_lite.runtime.TensorInfo.size`
          equals to :py:func:`tcim_lite.runtime.TensorInfo.mem_size`.

        Returns
        -------
        size : int
            The memory size of the tensor.
        """
        return self._info.mem_size


class Stream(object):
    """
    Represents a stream that is used by the module for inference.

    **Notes**

    When creating a :py:class:`Stream` object, the actual stream is not
    instantiated immediately. This object is initialized only when
    :py:func:`tcim_lite.runtime.Module.set_stream` is called with the
    :py:class:`Stream` object. This deferred instantiation allows for more
    efficient resource allocation during the model loading process.

    Examples
    --------

    .. code-block:: python

        import tcim_lite as tcim

        # Create a stream and set the stream to the module
        stream = tcim.runtime.Stream()
        module.set_stream(stream)

        # Synchronize the stream
        stream.sync()

        # Sync and yield the stream
        stream.sync_yield()

        # Destroy the stream immediately, it can also be destroyed automatically
        del stream
    """

    def __init__(self, auto_yield: bool = True):
        """
        Constructor for the Stream class.

        Parameters
        -------------
        auto_yield : bool
            Specifies if to automatically release IPU core resources after
            all tasks in the stream are completed. Defaults to ``True``.
        """
        self._stream = pytcim.Stream(auto_yield)

    def sync(self):
        """
        Waits for all tasks in the stream to complete.

        Note
        -----
        If the ``auto_yield`` parameter was set to ``True`` when
        initializing the :py:class:`Stream` object via the constructor,
        the IPU resources used by this stream will be
        automatically released after this method completes.


        **Examples**

        See example in :py:class:`Stream`.
        """
        status = self._stream.sync()
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Stream sync error: fatal error")
            raise RuntimeError(f"Stream sync error: {status}")

    def sync_yield(self):
        """
        Releases the IPU core resources that is used by the stream.

        Note
        -----
        Before releasing the IPU resources, the
        ``sync`` method is automatically
        invoked to ensure all operations
        in the stream are completed.


        **Examples**

        See example in :py:class:`Stream`.
        """
        status = self._stream.sync_yield()
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Stream yield error: fatal error")
            raise RuntimeError(f"Stream yield error: {status}")


class Buffer(object):
    """
    Represents a buffer that is used to save data on host CPU and Houmo device.
    """

    def __init__(self, buffer: pytcim.Buffer):
        """
        Constructor for the Buffer class.
        """
        self._buffer = buffer

    def copy_from_host(self, data : np.ndarray, offset : int = 0):
        """
        Copies data from host memory to the buffer on Houmo device.
        The total size of the data to copy (the data size pluses the offset)
        must not exceed the buffer size.

        Parameters
        -------------
        data : np.ndarray
            The source array in host memory to be copied.
        offset : int
            The starting offset within the buffer.
        """
        status = self._buffer.copy_from_host(data, offset)
        if status != pytcim.OK:
            raise RuntimeError(f"Buffer copy_from error: {status}")

    def copy_to_host(self, data : np.ndarray, offset : int = 0):
        """
        Copies data from the buffer on Houmo device to host memory.
        The total size of the data to copy (the data size pluses the offset)
        must not exceed the buffer size.

        Parameters
        -------------
        data : np.ndarray
            The source array on Houmo device to be copied.
        offset : int
            The starting offset within the buffer.
        """
        status = self._buffer.copy_to_host(data, offset)
        if status != pytcim.OK:
            raise RuntimeError(f"Buffer copy_to error: {status}")

    def memset(self, value : int = 0, size : int = 0, offset : int = 0):
        """
        Fills the specified buffer region with the same byte value.

        Parameters
        -------------
        value : int
            The int8 byte value written to the target region. Defaults to 0.
        size : int
            The number of bytes to initialize. If set to 0, all bytes from
            ``offset`` to the end of the buffer are initialized.
        offset : int
            The starting offset within the buffer.
        """
        status = self._buffer.memset(value, size, offset)
        if status != pytcim.OK:
            raise RuntimeError(f"Buffer memset error: {status}")

    def size(self):
        """
        Retrieves the size of the current :py:class:`Buffer` object in bytes.

        Returns
        -------
        size : int
            The memory size of the current :py:class:`Buffer` object in bytes.
        """
        status = self._buffer.init_status
        if status == pytcim.OK:
            return self._buffer.size
        else:
            raise RuntimeError(f"Buffer copy_to error: {status}")



class Tensor(object):
    """
    Represents an input, output, or intermediate computation result.
    """

    def __init__(self, info: TensorInfo = None, array: np.ndarray = None, tensor: pytcim.Tensor = None):
        """
        Constructor for the Tensor class.

        Parameters
        ----------------
        info : TensorInfo object
            The information of the tensor.
        array : numpy.ndarray
            The data of the tensor.
        tensor : pytcim.Tensor
            The existed pytcim tensor. ``Info`` and ``array`` will be ignored when tensor is set.
        """
        def init_by_tensor(self, tensor: pytcim.Tensor):
            if tensor.init_status != pytcim.OK:
                raise RuntimeError(f"Tensor init error: { tensor.init_status}.")
            self._tensor = tensor
            self._tinfo = TensorInfo(tensor.info)
            # cpu tensor always has its arry ref
            if tensor.device == pytcim.CPU:
                self._array = pytcim.Tensor.tensor_to_array(self._tensor)

        def init_empty_host_by_info(self, info :TensorInfo):
            self._tinfo = info
            self._tensor = pytcim.Tensor.create_host_tensor(info._info)
            self._array = pytcim.Tensor.tensor_to_array(self._tensor)

        def init_host_by_info_and_array(self, info: TensorInfo, array: np.ndarray):

            def get_yuv_img_sz_and_batch(info : TensorInfo):
                size_rato = YUV444SP_MAP[info.format]
                h, w = info.shape[-2:]
                batch = 1
                if len(info.shape) > 3:
                    batch = int(np.prod(info.shape[:-3]))
                return batch * int(h * w * size_rato), batch

            init_empty_host_by_info(self, info)
            # support for yuv4xxsp tensor
            if info.format in YUV444SP_MAP.keys():
                if info.is_contiguous():
                    compact_yuv_sz, batch = get_yuv_img_sz_and_batch(info) # e.g., 1.5 * H * W
                    allowed_sizes = {compact_yuv_sz} # set
                    if batch == 1: # if has batch, must check exactly
                        yuv_3channel_sz = int(np.prod(info.shape)) # 3 * H * W, with padding at the end
                        allowed_sizes.add(yuv_3channel_sz)
                    if array.size not in allowed_sizes:
                        allowed_sizes_text = " or ".join([str(x) for x in allowed_sizes])
                        raise RuntimeError(f"Unexpected {info.format} data size: expected {allowed_sizes_text}, actual {array.size}")
                    ## yuv end may have padding size
                    self._array[:compact_yuv_sz] = array.reshape(-1)[:compact_yuv_sz]
                else:
                    if array.size != info.mem_size:
                        raise RuntimeError(f"Unexpected {info.format} aligned mem size: expected {info.mem_size}, actual {array.size}")
                    self._array[:] = array.reshape(-1)[:]
            else:
                if len(array.shape) == 0:
                    ## rank0 need convert to rank 1
                    array = array.reshape(-1)
                ## check shape if equal
                if self._array.shape != array.shape:
                    raise RuntimeError(f"Unexpected input data shape: expected {self._array.shape}, actual {array.shape}")
                self._array[:] = array[:]


        if tensor is not None:
            init_by_tensor(self, tensor)
        elif array is not None:
            if info is None:
                raise RuntimeError(f"Info can not be none.")
            init_host_by_info_and_array(self, info, array)
        elif info is not None:
            init_empty_host_by_info(self, info)
        else:
            raise RuntimeError(f"Tensor init error: invalid input.")

    def clone(self, auto_copy: bool = True):
        """
        Allocates memory for a new current :py:class:`Tensor` object that
        is a copy of the current :py:class:`Tensor` object if ``auto_copy`` is true.

        Parameters
        ----------------
        auto_copy : bool, default
            Determines if the data stored in the buffer is copied to the new :py:class:`Tensor` object.

            - If set to ``true`` (default), a new buffer is allocated, and both the data stored
              in the buffer and its associated metadata (such as size and memory type) are copied
              to the new buffer.
            - If set to ``false``, a new buffer is allocated, and only the metadata
              (such as size and memory type) is copied to the new buffer, but its
              memory is uninitialized and does not contain the original data.
        """
        tensor = self._tensor.clone(auto_copy)
        if status:=tensor.init_status != pytcim.OK:
            raise RuntimeError(f"Tensor clone error: {status}")
        return Tensor(tensor=tensor)

    def copy_to(self, tensor):
        """
        Copies the tensor data of the current :py:class:`Tensor` object to
        another :py:class:`Tensor` object.

        **Notes**

        - Before calling this method, make sure the format, shape, and data
          type of source and target tensors are identical and valid.
        - This function automatically handles data alignment when required.

        Parameters
        ----------------
        tensor : Tensor
            The :py:class:`Tensor` object to copy to.

        Note
        -------
        Data may be modified during copying from the source to target due to differences
        in device type, contiguity requirements, and other data characteristics.
        """
        status = self._tensor.copy_to(tensor._tensor)
        if status != pytcim.OK:
            raise RuntimeError(f"Tensor copy_to error: {status}")

    def cast_to(self, tensor):
        """
        Converts tensor data to special data type.

        Note
        ------
        This method only supports tensor data stored on host.

        Parameters
        ----------------
        tensor : Tensor
            The :py:class:`Tensor` object to cast to.


        **Example**

        .. code-block:: python

            import tcim_lite as tcim
            # ...
            # Create a tensor of target dtype
            input_info = module.get_input_info(output_name).astype(np.float32)
            output_data = tcim.runtime.Tensor(input_info)
            # Get the module output data, and convert data to float32
            module.get_output(output_name).cast_to(output_data)
        """
        status = self._tensor.to_host(True).cast_to(tensor._tensor)
        if status != pytcim.OK:
            raise RuntimeError(f"Tensor cast_to error: {status}")
        return status

    def astype(self, dtype :Union[DataType, type], auto_cast : bool = True):
        """
        Creates a new tensor with the specified target data type, and optionally casts
        the data of original tensor with the target data type, stores casted data
        in the new tenor.

        The new tensor is created with a contiguous memory layout in host memory.
        The new tensor does not contain any quantization information (:ref:`QuantInfo<tcim::QuantInfo>`).

        Note
        -------
        - If ``auto_cast`` is set to ``false``, the new tensor is created without storing any data.
          To store data from original Tensor object, set ``auto_cast`` to ``true``, which will
          automatically cast data to the target data type, and stores data in the new tensor.
        - This function is only valid for non-image (multi-dimensional) tensors.

        Parameters
        ----------
        dtype : Union[DataType, type]
            The target data type for the new tensor. If a Python type, such as ``np.float32``
            is provided, it will be mapped to the corresponding internal `DataType`
            using ``TensorInfo.numpy_tcim_map``. See :py:class:`TensorInfo` for details.
        auto_cast : bool
            Specifies if to automatically cast the data of original Tensor object
            to the target data type specified in ``dtype``.
            If set to ``true``, the data will be automatically cast to the
            target data type with :py:func:`tcim_lite.runtime.Tensor.cast_to`,
            and stored in the new tensor. If set to ``false``, the new tensor will
            be created with target data
            type without performing data casting. Defaults to ``true``.

        Returns
        -------
        Tensor
            A new object with the specified data type without quantization information.

        Raises
        ------
        RuntimeError
            If the operation fails, such as due to unsupported data type conversion
            or invalid tensor type (image tensor).
        """
        if not isinstance(dtype, DataType):
            if not dtype in TensorInfo.numpy_tcim_map.keys():
                raise RuntimeError(f"Not support dtype : {dtype}")
            dtype = TensorInfo.numpy_tcim_map[dtype]
        tensor = self._tensor.astype(dtype, auto_cast)
        status = tensor.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Tensor astype error: {status}")
        return Tensor(tensor = tensor)

    # cast is inplaced by astype, and soon be removed in future
    cast = astype

    def select_batch(self, batch : List[int]):
        """
        Selects a batch of elements along the batch dimension from the
        original :py:class:`Tensor` object, and returns a new :py:class:`Tensor`
        object that shares the underlying memory with the original
        :py:class:`Tensor` object.

        Both the returned tensor and the original tensor reference the same
        memory address.

        Note
        ----------
        The returned tensor becomes invalid if the original tensor is destroyed.
        Accessing the returned tensor after the original tensor has been destroyed
        may result in undefined behavior due to a dangling pointer.

        Parameters
        ----------
        batch :List[int]
            A list of batch indices specifying the batch elements to select.

        Returns
        -------
        Tensor
            A new object that referencing the selected batch of elements
            form the original tensor.

        Raises
        ---------
        RuntimeError
             If the batch selection operation fails.
        """
        sub_tensor = self._tensor.select_batch(batch)
        status = sub_tensor.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"select_batch error: {status}")
        return Tensor(tensor = sub_tensor)

    def split_yuv(self):
        """
        Splits a YUV-formatted tensor into separate Y and UV tensors without
        additional memory allocation.

        This function extracts the Y (luminance) and UV (chrominance) components from
        a YUV tensor formatted as YUV420SP, YUV422SP, or YUV444SP. The resulting Y and
        UV tensors are stored as non-image format tensors and share the same underlying
        memory buffer as the original YUV tensor, avoiding additional memory allocation.

        Returns
        --------
        Tuple : Tensor, Tensor
            A tuple containing two tensors:

            - The first tensor represents the Y component.
            - The second tensor represents the UV component.

            Both tensors share the underlying data with the original YUV tensor,
            meaning they point to the same memory locations as the corresponding
            Y and UV components in the original tensor.

        Raises
        -----------
        RuntimeError
            If the YUV tensor splitting operation fails.
        """
        y_uv = pytcim.Tensor.split_yuv(self._tensor)
        return (Tensor(tensor = y_uv[0]), Tensor(tensor = y_uv[1]))

    def to_host(self, to_contiguous:bool = False):
        """
        Retrieves or creates a tensor in host memory with tensor data based on
        the current Tensor object.

        The following table summarizes the behavior of this function:

        - **Original Tensor Location** : The memory location of the original tensor.
        - **Is Contiguous** : Whether the memory layout of the original tensor is contiguous.
        - **to_contiguous Setting** : The value of the ``to_contiguous`` parameter.
        - **Returned Tensor** : Describes the returned tensor after performing this function, including
          if the returned tensor has contiguous or non-contiguous memory layout on host.

        .. tabularcolumns:: |m{0.3\\textwidth}|m{0.18\\textwidth}|m{0.15\\textwidth}|m{0.3\\textwidth}|
        .. table::

           +------------------------+-------------+----------------------+--------------------------------+
           |Original Tensor Location|Is Contiguous|to_contiguous Setting |Returned Tensor                 |
           +========================+=============+======================+================================+
           |On Houmo device memory  |Yes          |true/false            |New tensor, contiguous.         |
           +------------------------+-------------+----------------------+--------------------------------+
           |On Houmo device memory  |No           |true                  |New tensor, contiguous.         |
           +------------------------+-------------+----------------------+--------------------------------+
           |On Houmo device memory  |No           |false                 |New tensor, non-contiguous.     |
           +------------------------+-------------+----------------------+--------------------------------+
           |On Host memory          |Yes          |true/false            |Original tensor, contiguous.    |
           +------------------------+-------------+----------------------+--------------------------------+
           |On Host memory          |No           |true                  |New tensor, contiguous.         |
           +------------------------+-------------+----------------------+--------------------------------+
           |On Host memory          |No           |false                 |Original tensor, non-contiguous.|
           +------------------------+-------------+----------------------+--------------------------------+

        Parameters
        ----------
        to_contiguous : bool, optional
            Specifies if to return the tensor with contiguous or non-contiguous
            memory layout.
            If set to ``true``, the returned tensor is stored on host with
            contiguous in memory. If set to ``false``, the returned tensor
            preserves its original memory layout. Defaults to ``false``.

        Returns
        -------
        Tensor
            A new object representing the tensor stored in host memory.

        Raises
        ------
        RuntimeError
            If the operation fails, such as due to memory allocation or data copy errors.
        """
        host_tensor = self._tensor.to_host(to_contiguous)
        status = host_tensor.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"to_host error: {status}")
        return Tensor(tensor = host_tensor)

    def numpy(self):
        """
        Retrieves the data of the tensor.

        Returns
        -------
        array : numpy.array
            The data of the tensor.
        """
        if self._array is None:
            raise RuntimeError("Tensor.numpy in this tensor is not supported.")
        return self._array

    def buffer(self):
        """
        Retrieves the buffer that holds the data of the tensor.

        Returns
        -------
        array : numpy.array
            The buffer that holds the tensor data.
        """
        return Buffer(self._tensor.buffer())

    @property
    def info(self):
        """
        Retrieves the information of the tensor associated with the
        current :py:class:`Tensor` object.

        Returns
        -------
        info : TensorInfo
            The information of the tensor.
        """
        return self._tinfo

    @property
    def device(self):
        """
        Retrieves the device type on which the tensor data is stored.

        This method returns if the tensor data is stored on host CPU or
        Houmo device.

        Returns
        -------
        device : Device
            The device type on which the tensor data is stored.
        """
        return self._tensor.device

    @property
    def device_id(self):
        """
        Retrieves the logical ID of the Houmo device on which the tensor is stored.

        Returns
        -------
        device_id : int
            The logical ID of the Houmo device on which the associated
            tensor is stored. This is only applicable
            when the tensor data is stored on a Houmo device; otherwise, the
            returned value is meaningless.
        """
        return self._tensor.device_id


class Module(object):
    """
    Represents a module instance used for model inference in runtime.
    This is a wrapper of the TCIM module.

    **Example**

    Example1: Single model inference.

    .. code-block:: python

        import tcim_lite as tcim

        # Load the TCIM model
        module = tcim.runtime.Module.load("model_name.hmm")

        # Data preprocess
        input_data = cv2.imread("image.png")
        ...

        # Get the total number of model inputs
        input_num = module.get_num_inputs()
        # For each input
        for id in range(0, input_num):
            # Get the input name
            input_name = module.get_input_name(id)
            # Get the information about input data
            input_info = module.get_input_info(input_name)
            # Set input data to the input with the given input name
            module.set_input(input_name, input_data)

        # Infer model
        module.run()
        module.sync()

        # Get the total number of outputs
        output_num = module.get_num_outputs()
        # For each output:
        for id in range(0, output_num):
            # Get the output name
            output_name = module.get_output_name(id)
            # Get the information about output data
            output_info = module.get_output_info(output_name).astype(np.float32)
            # Get the output data
            output_data = module.get_output(output_name).astype(np.float32).numpy()

    Example2: Multi-model inference.

    .. code-block:: python

        # Load the first model
        part1 = tcim.runtime.Module.load("petr_part1.hmm")
        # Set the input of the first model
        for name in inputs:
            input_data = inputs[name]
            input_data = np.concatenate([input_data for i in range(batch)], axis=0)
            part1.set_input(name, input_data)

        # Load the second model
        part2 = tcim.runtime.Module.load("petr_part2.hmm")
        # Set the input name of the second model as the output name of the first model
        part2_input_name = "pts_bbox_head_transformer_reshape_0_reshape"

        # Infer the first model
        part1.run()
        part1.sync()
        # Get the output data of first model
        part1_output = part1.get_output(part2_input_name)
        # Pass the output data of first model to the second model
        part2.set_input(part2_input_name, part1_output)
        # Infer the second model
        part2.run()
        part2.sync()

        # Get the output of second model
        outputs = []
        for i in range(part2.get_num_outputs()):
            output_name = part2.get_output_name(i)
            output = part2.get_output(output_name)
            outputs.append(output)
    """

    def __init__(self, module):
        """
        Constructor for the Module class.
        """
        self.input_names = []
        self.output_names = []
        self.input_infos = {}
        self.output_infos = {}
        self.dev_output_infos = {}
        self._module = module
        input_num = self.get_num_inputs()
        for id in range(0, input_num):
            name = self.get_input_name(id)
            self.input_names.append(name)
            info = self.get_input_info(name)
            if info.format in YUV444SP_MAP.keys():
                # yuv4xxsp need to convert contiguous as default
                info = info.ascontiguous()
            self.input_infos[name] = info
        output_num = self.get_num_outputs()
        for id in range(0, output_num):
            name = self.get_output_name(id)
            self.output_names.append(name)
            self.output_infos[name] = self.get_output_info(name)

    @staticmethod
    def load(filename, option: Option = Option()):
        """
        Loads a built TCIM model with the specified model file and
        configuration options.

        Parameters
        ----------
        filename : str
             The file name and path of the built network model.
        option : Option
            The configuration options for loading the model, defined in
            :py:class:`Option`.

        Returns
        -------
        module : Module
            The runtime module that is used for inference.

        """
        module = pytcim.Module.load(filename, option._option)
        if module.init_status != pytcim.OK:
            if module.init_status == pytcim.ERR_FATAL:
                raise FatalError("Module load error: fatal error")
            raise RuntimeError(f"Module load error: {module.init_status}")
        return Module(module)

    @staticmethod
    def load_model_info(filename):
        """
        Loads and returns the model information as a JSON string from a
        binary model file (.hmm or .hmms).

        This function parses the specified binary model file and extracts its metadata,
        returning a JSON-formatted string that describes the model information
        (e.g., version, inputs/outputs, tensor shapes, and other attributes).

        .. note::
            Ensure that the binary model file is a precise binary match to the one
            generated after compilation. Any modification may lead to undefined
            behavior or incorrect metadata being reported.

        Parameters
        ----------
        filename : str
            The file name and path of the binary model file.

        Returns
        -------
        model_info : str
            A JSON string containing the model information.
        """
        json_str = pytcim.Module.load_model_info(filename)
        if not json_str:
            raise RuntimeError("Failed to load model info")
        return json_str

    def get_num_inputs(self):
        """
        Gets the total number of input tensors in the network model.

        Returns
        -------
        input_number : int
            The total number of input tensors.


        **Examples**

        See example in :py:class:`Module`.
        """
        input_num = self._module.get_num_inputs()
        return input_num

    def get_num_outputs(self):
        """
        Gets the total number of output tensors in the network model.

        Returns
        -------
        output_number : int
            The total number of output tensors.


        **Examples**

        See example in :py:class:`Module`.
        """
        output_num = self._module.get_num_outputs()
        return output_num

    def get_input_name(self, id):
        """
        Gets the name of the id-th input tensor on device.

        Parameters
        -------------
        id : int
            The position of the input tensor to query for in
            the network model.

        Returns
        -------
        input_name : str
            The name of the id-th input tensor.


        **Examples**

        See example in :py:class:`Module`.
        """
        name = self._module.get_input_name(id)
        if name == "":
            raise RuntimeError(f"Module get_input_name error: id = {id} not exist.")
        return name

    def get_output_name(self, id):
        """
        Gets the name of the id-th output tensor.

        Parameters
        -------------
        id : int
            The position of the output tensor to query for in
            the network model.

        Returns
        -------
        output_name : str
            The name of the id-th output tensor.


        **Examples**

        See example in :py:class:`Module`.
        """
        name = self._module.get_output_name(id)
        if name == "":
            raise RuntimeError(f"Module get_output_name error: id = {id} not exist.")
        return name

    def get_input_info(self, name):
        """
        Gets the tensor information, such as tensor shape and data type
        with the given input tensor name.

        Parameters
        ----------
        name : str
            The name of the input tensor to query for.

        Returns
        -------
        input_info : TensorInfo
            The information of the input tensor.


        **Examples**

        See example in :py:class:`Module`.
        """
        input_info = TensorInfo()
        input_info._info = self._module.get_input_info(name)
        status = input_info._info.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Module get_input_info error: {status}")
        return input_info

    def get_output_info(self, name):
        """
        Gets the information about the output tensor of model inference,
        such as tensor shape and data type with the given output tensor name.

        Parameters
        ----------
        name : str
            The name of the output tensor.

        Returns
        -------
        input_info : TensorInfo
            The information of the output tensor.


        **Examples**

        See example in :py:class:`Module`.
        """
        output_info = TensorInfo()
        output_info._info = self._module.get_output_info(name)
        status = output_info._info.init_status
        if status != pytcim.OK:
            raise RuntimeError(f"Module get_output_info error: {status}")
        return output_info

    def set_input(self, name, input_data):
        """
        Sets the input data to the pre-allocated memory on host or device
        with the given tensor name and input data.

        If the tensor data is stored on Houmo device,
        this method is only used for passing the intermediate computing result
        to the next module to avoid transmission between host and device.

        **Notes**

        This function can only be used with following data restrictions:

        .. tabularcolumns:: |m{0.2\\textwidth}|m{0.19\\textwidth}|m{0.23\\textwidth}|m{0.3\\textwidth}|
        .. table::

           +----------------------------------+------------+------------------------+------------------------+
           |Data Format                       |Device Type |Data Precision          |Data Alignment Required |
           +==================================+============+========================+========================+
           |YUV420SP                          |CPU         |fixed                   |NO                      |
           +----------------------------------+------------+------------------------+------------------------+
           |YUV422SP                          |CPU         |fixed                   |NO                      |
           +----------------------------------+------------+------------------------+------------------------+
           |YUV444SP                          |CPU         |fixed                   |NO                      |
           +----------------------------------+------------+------------------------+------------------------+
           |Non-image data                    |CPU         |quantized fixed         |NO                      |
           +----------------------------------+------------+------------------------+------------------------+
           |YUV420SP                          |HDPL        |fixed                   |YES                     |
           +----------------------------------+------------+------------------------+------------------------+
           |YUV422SP                          |HDPL        |fixed                   |YES                     |
           +----------------------------------+------------+------------------------+------------------------+
           |YUV444SP                          |HDPL        |fixed                   |YES                     |
           +----------------------------------+------------+------------------------+------------------------+
           |Non-image data                    |HDPL        |quantized fixed         |YES                     |
           +----------------------------------+------------+------------------------+------------------------+

        **For "quantized fixed" data precision type, you must quantize the model before calling this function.**

        Parameters
        ----------
        name : str
            The name of the input tensor.

        input_data : Tensor or numpy.ndarray
            The input tensor data. For non-image data, the input must be quantized.

        Note
        -------
        - If the original tensor data in host memory is not stored in a contiguous layout,
          the tensor data will be copied automatically to contiguous host CPU memory.
        - This function should be called before :py:func:`tcim_lite.runtime.Module.run`.


        **Examples**

        See example in :py:class:`Module`.
        """
        if type(input_data) == np.ndarray:
            # try normal contiguous tensor info from `input_infos` first then special y & uv tensor
            try:
                info = self.input_infos[name] if name in self.input_infos else self.get_input_info(name)
            except:
                status = self._module.get_input_info(name).init_status
                raise RuntimeError(f"Module set_input error: {status}")
            input_data = Tensor(info=info, array=input_data)
        else:
            assert type(input_data) == Tensor

        status = self._module.set_input(name, input_data._tensor)
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Module set_input error: fatal error")
            raise RuntimeError(f"Module set_input error: {status}")

    def set_dev_input(self, name, tensor : Tensor):
        """
        Sets the input data to the pre-allocated memory
        with the given tensor name and input data.

        **Note**

        - If the original tensor data in host memory is not stored in a contiguous layout,
          the tensor data will be copied automatically to contiguous host CPU memory.
        - Before calling this function, you must pre-allocate the tensor parameter
          by creating a Tensor object.
        - For multi-device models, the tensor must be on COMPND device.
        - The pre-allocated tensor must match the model's output tensor in format,
          data type, and shape, as retrieved via
          :py:func:`tcim_lite.runtime.Module.get_output_info`. This ensures
          that the output data can be correctly stored.
        - This function should be called before :py:func:`tcim_lite.runtime.Module.run`.

        Parameters
        ----------
        name : str
            The name of the input tensor.

        tensor : Tensor
            The input :py:class:`Tensor` object.

        """
        status = self._module.set_dev_input(name, tensor._tensor)
        if status != pytcim.OK:
            raise RuntimeError(f"Module set_dev_input error: {status}")

    def get_dev_input(self, name):
        """
        Gets the input tensor to the pre-allocated memory
        with the given tensor name.

        **Note**

        If the tensor name is set via
        :py:func:`tcim_lite.runtime.Option.set_dummy_tensors`,
        this function returns an error.

        Parameters
        ----------
        name : str
            The name of the input tensor.

        Returns
        -------
        tensor : Tensor
            Returns the input tensor.

        Note
        -------
        This function does not automatically copy tensor data to contiguous
        host CPU memory. You need to call :py:func:`tcim_lite.runtime.Tensor.to_host`
        and :py:func:`tcim_lite.runtime.Tensor.cast_to` to explicitly copy
        and convert tensor data to host CPU memory if needed.

        """
        tensor = self._module.get_dev_input(name)
        if tensor.init_status != pytcim.OK:
            raise RuntimeError(f"Module get_input error: {tensor.init_status}")
        return Tensor(tensor = tensor)

    @deprecated("Use get_dev_input instead.")
    def get_input(self, name : str):
        return self.get_dev_input(name)

    def set_dev_output(self, name, tensor: Tensor):
        """
        Sets the output data to the pre-allocated memory on Houmo device with the given
        tensor name. The output data is output tensors defined with the Tensor objects.

        **Note**

        - Before calling this function, you must pre-allocate the tensor parameter
          by creating a Tensor object.
        - For multi-device models, the tensor must be on COMPND device.
        - The pre-allocated tensor must match all attributes of the corresponding model
          output tensor, with the same name specified in the ``name`` parameter, as
          retrieved via :py:func:`tcim_lite.runtime.Module.get_output_info`, and must
          be allocated on the same device type (CPU or Houmo device) and device ID as
          that output tensor.
        - This function does not automatically copy tensor data to contiguous
          host CPU memory. You need to call :py:func:`tcim_lite.runtime.Tensor.to_host`
          and :py:func:`tcim_lite.runtime.Tensor.cast_to` to explicitly copy
          and convert tensor data to host CPU memory if needed.

        Parameters
        ----------
        name : str
            The name of the output tensor.
        tensor : Tensor
            The output :py:class:`Tensor` object.

        """
        status = self._module.set_dev_output(name, tensor._tensor)
        if status != pytcim.OK:
            raise RuntimeError(f"Module set_output error: {status}")

    @deprecated("Use set_dev_output instead.")
    def set_output(self, name : str, tensor : Tensor):
        return self.set_dev_output(name, tensor)

    def get_output(self, name, device: Device = Device.CPU):
        """
        Gets output data from pre-allocated memory on host or Houmo device
        with the given tensor name.

        **Note**

        - If the original tensor data in host memory is not stored in a contiguous layout,
          the tensor data will be copied automatically to contiguous host CPU memory.
        - Before calling this function, you must pre-allocate the tensor parameter
          by creating a Tensor object.
        - The pre-allocated tensor must match the model's output tensor in format,
          data type, and shape, as retrieved via
          :py:func:`tcim_lite.runtime.Module.get_output_info`. This ensures
          that the output data can be correctly stored.
        - This function should be called after :py:func:`tcim_lite.runtime.Module.run`
          and :py:func:`tcim_lite.runtime.Module.sync`.

        Parameters
        ----------
        name : str
            The name of the output tensor.

        device : Device
            The device type on which the output data is stored.

        Returns
        -------
        output_data : Numpy array
            The output data of the model inference.


        **Examples**

        See example in :py:class:`Module`.
        """
        if device != Device.CPU:
            output = self._module.get_dev_output(name)
            if output.init_status != pytcim.OK:
                raise RuntimeError(f"Module get_output error: {output.init_status}")
            return Tensor(tensor=output)
        else:
            output = Tensor(self.output_infos[name])
            status = self._module.get_output(name, output._tensor)
            if status != pytcim.OK:
                raise RuntimeError(f"Module get_output error: {status}")
            return output

    def get_dev_output(self, name):
        """
        Gets output data from pre-allocated memory on host or Houmo device
        with the given tensor name.

        Parameters
        ----------
        name : str
            The name of the output tensor.
        Note
        -------
        This function does not automatically copy tensor data to contiguous
        host CPU memory. You need to call :py:func:`tcim_lite.runtime.Tensor.to_host`
        and :py:func:`tcim_lite.runtime.Tensor.cast_to` to explicitly copy
        and convert tensor data to host CPU memory if needed.

        """
        output = self._module.get_dev_output(name)
        if output.init_status != pytcim.OK:
            raise RuntimeError(f"Module get_output error: {output.init_status}")
        return Tensor(tensor=output)


    def run(self, sync=False, run_option=RunOption()):
        """
        Infers a model.

        Parameters
        ----------
        sync : bool
            Specifies if to run the module synchronously for each round.
            If set to ``true``, the module runs synchronously.
            The default value is ``false``.
        run_option : RunOption
            The configuration options for module inference.


        **Examples**

        See example in :py:class:`Module`.
        """
        status = self._module.run(sync, run_option._object)
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Module run error: fatal error")
            raise RuntimeError(f"Module run error: {status}")

    def sync(self):
        """
        Waits for the completion of all preceding tasks in the stream that is
        related to the module.

        Note
        -----
        If the ``auto_yield`` parameter was set to ``True`` when
        initializing the :py:class:`Stream` object via the constructor,
        the IPU resources used by this stream will be
        automatically released after this method completes.
        """
        status = self._module.sync()
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Module sync error: fatal error")
            raise RuntimeError(f"Module sync error: {status}")

    def dump_inout(self, path):
        """
        Saves all input/output tensors of the current module to the specified
        directory, along with a tester-compatible ``model.json``.

        The output directory will contain:

        - ``input_<name>.npy`` for each input tensor.
        - ``output_<name>.npy`` for each output tensor.
        - ``model.json`` describing Golden and Model metadata.

        Parameters
        ----------
        path : str
            The target directory path. Created automatically if it does not exist.

        Returns
        -------
        status : Status
            ``Status.OK`` on success.

        Raises
        ------
        RuntimeError
            If the dump operation fails.
        """
        status = self._module.dump_inout(path)
        if status != pytcim.OK:
            raise RuntimeError(f"Module dump_inout error: {status}")
        return True

    def load_dump_input(self, path):
        """
        Loads dumped input tensors from a DumpInOut directory and sets them
        into the current module.

        This API reads ``model.json`` under ``path`` and loads all tensors
        listed in ``Golden.inputs``.

        Parameters
        ----------
        path : str
            Directory containing ``model.json`` and dumped ``.npy`` files.

        Returns
        -------
        status : Status
            ``Status.OK`` on success.

        Raises
        ------
        RuntimeError
            If loading fails with a non-OK status.
        """
        status = self._module.load_dump_input(path)
        if status != pytcim.OK:
            raise RuntimeError(f"Module load_dump_input error: {status}")
        return True

    def set_stream(self, stream: Stream):
        """
        Sets a stream to be used for model inference.

        Parameters
        ----------
        stream : Stream
            The stream to be set.
        """
        status = self._module.set_stream(stream._stream)
        if status != pytcim.OK:
            if status == pytcim.ERR_FATAL:
                raise FatalError("Module set_stream error: fatal error")
            raise RuntimeError(f"Module set_stream error: {status}")

    def get_model_version(self):
        """
        Retrieves the date when the model is compiled.

        Returns
        -------
        version : str
            Returned the date when the model is compiled.
        """
        return self._module.get_model_version()

    def get_custom_msg(self):
        """
        Retrieves the the custom message when the model is compiled by option '--custom_msg'.

        Returns
        -------
        version : str
            Returned the custom message when the model is compiled.
        """
        return self._module.get_custom_msg()

    @property
    def init_status(self):
        """
        Returns the status of the initialization.

        Returns
        -------
        status : int
            The status of the initialization.
        """
        return self._module.init_status


def load(filename, option: Option = Option()):
    """
    Loads a built TCIM model with the specified model file. Same as
    :py:func:`tcim_lite.runtime.Module.load`.

    Parameters
    ----------
    filename : str
        The file path of the built TCIM model.
    option : Option
        The configuration options for module initialization, defined in
        :py:class:`Option`.

    Returns
    -------
    module : Module
        The runtime module that is used for inference.
    """
    return Module.load(filename, option)

def load_model_info(filename):
    """
    Loads and returns the model information as a JSON string from a binary
    model file (.hmm or .hmms).

    This function parses the specified binary model file and extracts its metadata,
    returning a JSON-formatted string that describes the model information
    (e.g., version, inputs/outputs, tensor shapes, and other attributes).

    .. note::
        Ensure that the binary model file is a precise binary match to the one
        generated after compilation. Any modification may lead to undefined
        behavior or incorrect metadata being reported.

    Parameters
    ----------
    filename : str
        The file name and path of the binary model file.

    Returns
    -------
    model_info : str
        A JSON string containing the model information.
    """
    return Module.load_model_info(filename)