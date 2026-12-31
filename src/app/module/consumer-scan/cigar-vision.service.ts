import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import config from '../../config';

export const SUPPORTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;
type SupportedImageType = (typeof SUPPORTED_IMAGE_TYPES)[number];

const BandReadingSchema = z.object({
  isCigar: z
    .boolean()
    .describe('True only if the photo shows a cigar, cigar band or box.'),
  brand: z.string().nullable().describe('Brand printed on the band.'),
  productLine: z
    .string()
    .nullable()
    .describe('Product line or series, without the brand.'),
  vitola: z.string().nullable().describe('Size or vitola name if printed.'),
  bandText: z.string().describe('All legible text on the band, verbatim.'),
  confidence: z.enum(['high', 'medium', 'low']),
});

export type BandReading = z.infer<typeof BandReadingSchema>;

export type KnownCigarLabel = { brand: string; productLine: string };

const SYSTEM_PROMPT = `You identify premium cigars from photos of their bands, labels or boxes for a cigar discovery app.

Read the band carefully and report the brand, product line and vitola exactly as printed. When the printed text matches an entry in the catalog list, use the catalog's spelling so it can be matched. A band can belong to a cigar that is not in the catalog: report what is printed rather than forcing a catalog entry.

If the text is blurred, cut off or hidden, give only what you can read, set the other fields to null, and lower the confidence. Do not guess a brand from colours or band shape alone. If the photo does not show a cigar, set isCigar to false.`;

@Injectable()
export class CigarVisionService {
  private readonly logger = new Logger(CigarVisionService.name);
  private client?: Anthropic;

  isConfigured(): boolean {
    return Boolean(config.anthropic.apiKey);
  }

  async readBand(
    image: Buffer,
    mediaType: string,
    catalog: KnownCigarLabel[],
  ): Promise<BandReading> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Cigar photo recognition is not configured on the server.',
      );
    }
    if (!SUPPORTED_IMAGE_TYPES.includes(mediaType as SupportedImageType)) {
      throw new BadRequestException('Upload a JPEG, PNG, WEBP or GIF photo.');
    }

    // Stable catalog first so repeated scans share the cached prefix.
    const catalogText = catalog
      .map((item) => `${item.brand} | ${item.productLine}`)
      .join('\n');

    try {
      const response = await this.getClient().beta.messages.parse({
        model: config.anthropic.model,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: {
          effort: 'low',
          format: betaZodOutputFormat(BandReadingSchema),
        },
        system: [
          { type: 'text', text: SYSTEM_PROMPT },
          {
            type: 'text',
            text: `Catalog (brand | product line):\n${catalogText}`,
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mediaType as SupportedImageType,
                  data: image.toString('base64'),
                },
              },
              { type: 'text', text: 'Identify this cigar.' },
            ],
          },
        ],
      });

      if (response.stop_reason === 'refusal' || !response.parsed_output) {
        this.logger.warn(
          `Band reading returned no result (stop_reason=${response.stop_reason})`,
        );
        throw new ServiceUnavailableException(
          'We could not read this photo. Try again with the band in focus.',
        );
      }
      return response.parsed_output;
    } catch (error) {
      if (error instanceof Anthropic.BadRequestError) {
        this.logger.warn(`Vision request rejected: ${error.message}`);
        throw new BadRequestException(
          'This photo could not be processed. Try a smaller JPEG or PNG.',
        );
      }
      if (error instanceof Anthropic.AuthenticationError) {
        this.logger.error('Anthropic API key was rejected');
        throw new ServiceUnavailableException(
          'Cigar photo recognition is not configured on the server.',
        );
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new ServiceUnavailableException(
          'Photo recognition is busy. Please try again in a moment.',
        );
      }
      if (error instanceof Anthropic.APIError) {
        this.logger.error(`Vision request failed: ${error.message}`);
        throw new ServiceUnavailableException(
          'Photo recognition is temporarily unavailable.',
        );
      }
      throw error;
    }
  }

  private getClient(): Anthropic {
    this.client ??= new Anthropic({
      apiKey: config.anthropic.apiKey,
      timeout: 60_000,
    });
    return this.client;
  }
}
