import { useState } from 'react'
import { QUESTIONS, type QuizOption } from '../data/questions'
import { buildProfile } from '../lib/profile'
import { RadarChart } from '../components/RadarChart'
import { CONCERN_LABEL, SKIN_TYPE_DESC, SKIN_TYPE_LABEL } from '../lib/labels'
import type { SkinProfile } from '../types'

export function Onboarding({
  onDone,
  onDemo,
}: {
  onDone: (profile: SkinProfile) => void
  onDemo: () => void
}) {
  const [step, setStep] = useState(-1)
  const [answers, setAnswers] = useState<(QuizOption | null)[]>(() => QUESTIONS.map(() => null))
  const [result, setResult] = useState<SkinProfile | null>(null)

  const total = QUESTIONS.length

  function choose(option: QuizOption) {
    const next = answers.slice()
    next[step] = option
    setAnswers(next)
    window.setTimeout(() => {
      if (step === total - 1) {
        const picked = next.filter((item): item is QuizOption => item !== null)
        setResult(buildProfile(picked))
        setStep(total)
      } else {
        setStep(step + 1)
      }
    }, 240)
  }

  if (step === -1) {
    return (
      <div className="onboard">
        <div className="brand-mark">某种皮肤</div>
        <h1>
          记录一点，
          <br />
          皮肤会给你反馈。
        </h1>
        <p className="lead">
          先花两分钟建立肤质档案。之后每天聊聊吃了什么、睡得怎样，就能拿到今天该做什么的护肤建议。
        </p>
        <ul className="welcome-list">
          <li>
            <b>12 个问题</b>，建立你的肤质画像
          </li>
          <li>
            <b>30 秒</b>，记录饮食、作息和皮肤感受
          </li>
          <li>
            <b>有依据</b>的建议，不做疾病诊断
          </li>
        </ul>
        <button type="button" className="primary-btn" onClick={() => setStep(0)}>
          开始建立档案
        </button>
        <button type="button" className="text-btn" onClick={onDemo}>
          先用示例档案看看
        </button>
        <p className="fineprint">示例会写入一份混油皮近 5 天的记录，可随时重做问卷或清空。</p>
      </div>
    )
  }

  if (step >= total && result) {
    return (
      <div className="onboard">
        <div className="result-head">
          <p className="eyebrow">你的肤质画像</p>
          <h1>{SKIN_TYPE_LABEL[result.skinType]}</h1>
        </div>
        <div className="card result-card">
          <RadarChart scores={result.scores} />
        </div>
        <p className="result-desc">{SKIN_TYPE_DESC[result.skinType]}</p>
        <div className="tag-row">
          {result.concerns.map((concern) => (
            <span className="pill soft" key={concern}>
              {CONCERN_LABEL[concern]}
            </span>
          ))}
        </div>
        <button type="button" className="primary-btn" onClick={() => onDone(result)}>
          进入今天的记录
        </button>
        <p className="fineprint">建议仅供生活方式参考，不替代皮肤科医生的诊断。</p>
      </div>
    )
  }

  const question = QUESTIONS[step]
  const progress = ((step + 1) / total) * 100

  return (
    <div className="onboard">
      <div className="quiz-top">
        <button
          type="button"
          className="ghost-btn"
          onClick={() => setStep(step === 0 ? -1 : step - 1)}
        >
          上一步
        </button>
        <span className="quiz-count">
          {step + 1} / {total}
        </span>
      </div>
      <div className="progress">
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className="quiz-body" key={step}>
        <h1 className="quiz-title">{question.title}</h1>
        {question.hint && <p className="hint">{question.hint}</p>}
        <div className="options">
          {question.options.map((option, index) => (
            <button
              type="button"
              key={`${question.id}-${index}`}
              className={`option${answers[step] === option ? ' selected' : ''}`}
              onClick={() => choose(option)}
            >
              <span className="option-label">{option.label}</span>
              {option.desc && <span className="option-desc">{option.desc}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
