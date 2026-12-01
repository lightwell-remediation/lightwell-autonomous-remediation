import { motion } from 'framer-motion';

interface Props {
  src: string;
  /** Omit both when the image carries its own title, as the architecture
   *  diagram does — a second copy above it only steals height. */
  title?: string;
  subtitle?: string;
  /** For the alt text when there is no visible title. */
  alt: string;
  darkMode: boolean;
}

export function ImageSlide({ src, title, subtitle, alt, darkMode: d }: Props) {
  const captioned = Boolean(title || subtitle);

  return (
    <div className="flex flex-col items-center gap-3 py-1">
      {captioned && (
        <div className="text-center">
          {title && (
            <h2 className={`text-2xl font-bold tracking-tight ${d ? 'text-slate-100' : 'text-slate-900'}`}>
              {title}
            </h2>
          )}
          {subtitle && (
            <p className={`text-sm mt-1 ${d ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</p>
          )}
        </div>
      )}
      <motion.div
        className={`frame ${d ? 'bg-white/95' : 'bg-white'}`}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
      >
        <img
          src={src}
          alt={alt}
          className={`${captioned ? 'slide-img' : 'slide-img-bare'} max-w-full object-contain`}
        />
      </motion.div>
    </div>
  );
}
