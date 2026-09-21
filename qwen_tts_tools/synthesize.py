#!/usr/bin/env python3
"""Test a local fine-tuned custom-voice checkpoint; writes WAV, never commands a robot."""
import argparse
from pathlib import Path


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--model', required=True, help='Local fine-tuned checkpoint directory')
    p.add_argument('--speaker', default='thai_a2')
    p.add_argument('--text', required=True)
    p.add_argument('--output', default='thai-test.wav')
    args = p.parse_args()
    if not Path(args.model).is_dir():
        p.error('--model must be a local checkpoint directory')
    if not args.text.strip():
        p.error('--text cannot be empty')
    import torch
    import soundfile as sf
    from qwen_tts import Qwen3TTSModel
    if not torch.cuda.is_available():
        p.error('This example requires a CUDA GPU; see A2.md#install')
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    model = Qwen3TTSModel.from_pretrained(args.model, device_map='cuda:0',
                                         dtype=dtype, attn_implementation='sdpa')
    # Thai is not an officially supported language. Auto is an experiment,
    # not a claim that fine-tuning added a Thai language token.
    wavs, sr = model.generate_custom_voice(text=args.text, language='Auto', speaker=args.speaker)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(output), wavs[0], sr)
    print(f'WAV saved: {output.resolve()} — listen and evaluate Thai pronunciation before use')


if __name__ == '__main__':
    main()
