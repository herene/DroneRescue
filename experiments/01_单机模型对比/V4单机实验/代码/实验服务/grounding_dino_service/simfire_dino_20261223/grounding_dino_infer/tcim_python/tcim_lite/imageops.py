import numpy as np
from . import pytcim
from enum import IntEnum
from typing import List, Union
from .runtime import Tensor, Stream
DataFmt = pytcim.DataFmt
DataType = pytcim.DataType
YUV444SP_MAP = {
    pytcim.DataFmt.YUV420SP : 1.5,
    pytcim.DataFmt.YUV422SP : 2,
    pytcim.DataFmt.YUV444SP : 3
}
ResizerOption = pytcim.imageops.ResizerOption
ResizerRunOption = pytcim.imageops.ResizerRunOption
ColorConverterOption = pytcim.imageops.ColorConverterOption
RectRoi = pytcim.imageops.RectRoi
RectPad = pytcim.imageops.RectPad

class Resizer(object):
    """
    Represents a Resizer instance used for image processing operations
    including cropping, resizing, padding, and implementation
    with multiple interpolation modes.
    """
    def __init__(self, option: ResizerOption):
        """
        Initializes a Resizer object.

        Parameters
        ----------
        option : ResizerOption
            The configuration options for the image processing.
            ``ResizerOption`` is a wrapper of the C++ class
            :ref:`ImageOps::Resizer::Option<tcim_Resizer_Option>`.
        """
        self.resizer = pytcim.imageops.Resizer()
        status = self.resizer.init(option)
        if status != pytcim.OK:
            raise RuntimeError(f"Resizer init error: {status}")

    def set_stream(self, stream: Stream):
        """
        Sets the stream for image processing.

        Parameters
        ----------
        stream : Stream
            The stream to be set for image processing.
        """
        status = self.resizer.set_stream(stream._stream)
        if status != pytcim.OK:
            raise RuntimeError(f"Resizer set_stream error: {status}")

    def get_stream(self):
        """
        Retrieves the stream used for image processing.

        Returns
        -------
        stream : Stream
            The stream for image processing.
        """
        stream = Stream()
        stream._stream = self.resizer.get_stream()
        return stream

    def sync(self):
        """
        Waits for the completion of all preceding tasks in the stream that is
        related to the image processing.
        """
        status = self.resizer.sync()
        if status != pytcim.OK:
            raise RuntimeError(f"Resizer sync error: {status}")

    def run(self, input: Tensor, output: Tensor, run_option: ResizerRunOption, sync = True):
        """
        Processing images with the given configurations.

        Parameters
        ----------
        input : Tensor
            The input tensor containing the image in YUV format.
        output : Tensor
            The output tensor where the processed image will be stored.
        run_option : ResizerRunOption
            The configuration options for image processing. ``ResizerRunOption``
            is a wrapper of the C++ class
            :ref:`ImageOps::Resizer::Option<tcim_Resizer_RunOption>`.
        sync : bool, optional
            A flag to indicate if to automatically synchronize the stream.
            If set to ``True``, this function will wait for all tasks related to
            image processing in the stream to complete before returning. If set
            to ``False``, this function will be executed asynchronously, returning
            immediately without waiting.
        """
        status = self.resizer.run(input._tensor, output._tensor, run_option, sync)
        if status != pytcim.OK:
            raise RuntimeError(f"Resizer sync error: {status}")

    def get_input_num(self):
        """
        Retrieves the total number of input tensors.

        Returns
        -------
        input_number : int
            The total number of input tensors.
        """
        return self.resizer.get_input_num()

    def get_output_num(self):
        """
        Retrieves the total number of output tensors.

        Returns
        -------
        output_number : int
            The total number of output tensors.
        """
        return self.resizer.get_output_num()

    def get_input_tensor(self, idx):
        """
        Retrieves the input tensor with the given index.

        Parameters
        ----------
        idx : int
            The index of the input tensor.

        Returns
        -------
        tensor : Tensor
            Returns the input tensor.
        """
        tensor = self.resizer.get_input_tensor(idx)
        if tensor.init_status != pytcim.OK:
            raise RuntimeError(f"Resizer get_input_tensor error: {tensor.init_status}")
        return Tensor(tensor = tensor)

    def get_output_tensor(self, idx):
        """
        Retrieves the output tensor with the given index.

        Parameters
        ----------
        idx : int
            The index of the output tensor.

        Returns
        -------
        tensor : Tensor
            Returns the output tensor.
        """
        tensor = self.resizer.get_output_tensor(idx)
        if tensor.init_status != pytcim.OK:
            raise RuntimeError(f"Resizer get_output_tensor error: {tensor.init_status}")
        return Tensor(tensor = tensor)

class ColorConverter(object):
    """
    Represents a ColorConverter instance used for color conversion in runtime.
    This is a wrapper of the TCIM color converter.
    """
    def __init__(self, option: ColorConverterOption):
        """
        Initializes a ColorConverter object.

        Parameters
        ----------
        option : ColorConverterOption
            The configuration options for the ColorConverter.
            ``ColorConverterOption`` is a wrapper of the C++ class
            :ref:`ImageOps::ColorConverter::Option<tcim_ColorConverter_Option>`.
        """
        self.color_cvt = pytcim.imageops.ColorConverter()
        status = self.color_cvt.init(option)
        if status != pytcim.OK:
            raise RuntimeError(f"ColorConverter init error: {status}")

    def set_stream(self, stream: Stream):
        """
        Sets the stream used for image format conversion.

        Parameters
        ----------
        stream : Stream
            The stream to be set for image format conversion.
        """
        status = self.color_cvt.set_stream(stream._stream)
        if status != pytcim.OK:
            raise RuntimeError(f"ColorConverter set_stream error: {status}")

    def get_stream(self):
        """
        Retrieves the stream used for image format conversion.

        Returns
        -------
        stream : Stream
            The stream for image format conversion.
        """
        stream = Stream()
        stream._stream = self.color_cvt.get_stream()
        return stream

    def sync(self):
        """
        Waits for the completion of all preceding tasks in the stream that is
        related to the image format conversion.
        """
        status = self.color_cvt.sync()
        if status != pytcim.OK:
            raise RuntimeError(f"ColorConverter sync error: {status}")

    def run(self, input: Tensor, output: Tensor, sync = True):
        """
        Converts images from YUV420SP, YUV422SP, or YUV444SP format to
        RGB Planar format.

        Parameters
        ----------
        input : Tensor
            The input tensor containing the image in YUV format.
        output : Tensor
            The output tensor where the converted RGB Planar image will be
            stored.
        sync : bool, optional
            A flag to indicate if to automatically synchronize the stream.
            If set to ``True``, this function will wait for all tasks related to
            the image format conversion in the stream to complete before returning.
            If set to ``False``, this function will be executed asynchronously,
            returning immediately without waiting.
        """
        status = self.color_cvt.run(input._tensor, output._tensor, sync)
        if status != pytcim.OK:
            raise RuntimeError(f"ColorConverter sync error: {status}")

    def get_input_num(self):
        """
        Retrieves the total number of input tensors.

        Returns
        -------
        input_number : int
            The total number of input tensors.
        """
        return self.color_cvt.get_input_num()

    def get_output_num(self):
        """
        Retrieves the total number of output tensors.

        Returns
        -------
        output_number : int
            The total number of output tensors.
        """
        return self.color_cvt.get_output_num()

    def get_input_tensor(self, idx):
        """
        Retrieves input tensor with the given index.

        Parameters
        ----------
        idx : int
            The index of the input tensor.

        Returns
        -------
        tensor : Tensor
            Returns the input tensor.
        """
        tensor = self.color_cvt.get_input_tensor(idx)
        if tensor.init_status != pytcim.OK:
            raise RuntimeError(f"ColorConverter get_input_tensor error: {tensor.init_status}")
        return Tensor(tensor = tensor)

    def get_output_tensor(self, idx):
        """
        Retrieves output tensor with the given index.

        Parameters
        ----------
        idx : int
            The index of the output tensor.

        Returns
        -------
        tensor : Tensor
            Returns the output tensor.
        """
        tensor = self.color_cvt.get_output_tensor(idx)
        if tensor.init_status != pytcim.OK:
            raise RuntimeError(f"ColorConverter get_output_tensor error: {tensor.init_status}")
        return Tensor(tensor = tensor)
