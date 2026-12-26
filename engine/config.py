# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
SAMPLE_RATE = 22_050
STREAM_SAMPLE_RATE = 22_050  # shared standard rate for preview, web, and CLI renders
BIT_DEPTH   = "PCM_16"
FADE_SECS   = 2.0      # global safety fade-in/out; layers have their own envelopes

# High-resolution mode constants (activated via --hires flag)
HIRES_SAMPLE_RATE = 48_000
HIRES_BIT_DEPTH   = "PCM_24"


def set_hires():
    """Switch to 48kHz/24-bit for the current process."""
    global SAMPLE_RATE, BIT_DEPTH
    SAMPLE_RATE = HIRES_SAMPLE_RATE
    BIT_DEPTH   = HIRES_BIT_DEPTH
